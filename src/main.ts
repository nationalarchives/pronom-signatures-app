import {app, BrowserWindow, ipcMain, protocol, safeStorage, shell} from "electron";
import * as path from "path";
import * as nunjucks from "nunjucks";
import axios from "axios"
import fs from "fs"
import {FormatInfo, IDeviceCode} from "../interface";
import * as git from "isomorphic-git"
import * as http from "isomorphic-git/http/node"
import {createEditPage, submitChanges} from "./edit";
import qs from "querystring"
import {getDiff} from 'json-difference'

const CLIENT_ID = "Ov23liynJ5KNQ4hnwpO8"

function getToken(): string {
    return safeStorage.decryptString(fs.readFileSync(path.resolve(app.getPath("userData"), "gh_token")))
}

async function search(q: string) {
    const response = await axios.get("https://d21gi86t6uhf68.cloudfront.net/results", {
        params: {q}, headers: {'Accept': 'application/json', 'Content-Type': 'application/json'}
    })
    const data = response.data
    console.log(data)

    return nunjucks.render("results.html", {data, search_term: q})
}

function loadAsset(name: string) {
    return fs.readFileSync(path.resolve(__dirname, "..", "node_modules", "@nationalarchives","frontend", "nationalarchives", name)).toString()
}

function headers(contentType: string) {
    return {headers: {'Content-Type': `text/${contentType}`}}
}

async function getChangedFiles(dir: string) {
    const filter = (s: string) => s.startsWith("actors/") || s.startsWith("signatures/")
    const gitStatus = await git.statusMatrix({fs, dir, filter})
    return gitStatus
        .filter(status => status[2] === 2)
        .map(status => status[0]);
}

async function createChangesPage() {
    const dir = path.resolve(app.getPath("userData"), "signature-files");
    const changedFiles = await getChangedFiles(dir);
    const data: { puid: string, added: string, edited: string, removed: string }[] = []
    for (const filepath of changedFiles) {
        const oid = await git.resolveRef({fs, dir, ref: 'HEAD'});
        const {blob} = await git.readBlob({fs, dir, oid, filepath});

        const headJson = JSON.parse(new TextDecoder().decode(blob));
        const currentJson = JSON.parse(fs.readFileSync(path.resolve(dir, filepath)).toString());
        const diff = getDiff(headJson, currentJson)
        const added = diff.added
            .filter(a => typeof a[1] !== "object")
            .map(a => a[0])
            .join("<br>");
        const edited = diff.edited.map((a) => `<b>${a[0]}</b>: ${a[1] ? a[1] : 'null'} -> ${a[2]}`).join("<br>");
        const removed = diff.removed.map((a) => a[0]).join("<br>");

        const puid = filepath.split(path.sep).slice(1).join("/").replace(".json", "")
        data.push({puid, added, edited, removed})
    }
    return nunjucks.render("changes.html", {data});
}

async function getFormJson(req: Request) {
    const chunks = [];
    for await (const chunk of req.body) {
        chunks.push(chunk)
    }
    const formData = Buffer.concat(chunks).toString("utf-8");
    return qs.parse(formData);
}

async function commitAndPush(req: Request) {
    const dir = path.resolve(app.getPath("userData"), "signature-files");
    const changedFiles = await getChangedFiles(dir);
    for (const filepath of changedFiles) {
        await git.add({fs, dir, filepath});
    }
    const {name, email, login} = await getGithubUser()
    const author = {name, email}
    const commitFormJson = await getFormJson(req);
    const message = commitFormJson.message.toString()
    const title = message.split("\n")[0]
    const body = message.split("\n").slice(1).join("\n")
    await git.commit({fs, author, dir, committer: author, message})
    const token = getToken()
    await git.push({fs, http, dir, onAuth: () => ({username: login, password: token})})
    const head = await git.currentBranch({fs, dir})
    if (head) {
        const url = await createPullRequest({title, body, head}, token)
            .catch(err => Promise.reject(err))
        console.log(url)
        await git.checkout({fs, dir, ref: 'develop'})
        const success = nunjucks.render("success.html", {url})
        return new Response(success, headers("html"))
    } else {
        return Promise.reject("Cannot get current branch")
    }
}

async function handler(req: GlobalRequest): Promise<GlobalResponse> {
    const url = new URL(req.url)
    const urlPath = url.pathname.substring(1)
    switch (true) {
        case urlPath.includes("fmt/"):
            const editPage = await createEditPage(urlPath)
            return new Response(editPage, headers("html"))
        case urlPath.includes(".css"):
            return new Response(loadAsset(urlPath), headers("css"))
        case urlPath.includes(".js"):
            const localJsPath = path.resolve(__dirname, urlPath)
            if (fs.existsSync(localJsPath)) {
                return new Response(fs.readFileSync(localJsPath).toString(), headers("javascript"))
            }
            return new Response(loadAsset(urlPath), headers("javascript"))
        case urlPath === "login":
            const deviceCode = await getDeviceCode()
            const loginPage = nunjucks.render("login.html", deviceCode)
            return new Response(loginPage, headers("html"))
        case urlPath === "results":
            const q = url.searchParams.get("q")
            const resultsPage = await search(q)
            return new Response(resultsPage, headers("html"))
        case urlPath === "changes":
            const changesPage = await createChangesPage();
            return new Response(changesPage, headers("html"))
        case urlPath === "commit":
            return await commitAndPush(req).catch(err => {
                console.log(err)
                fs.writeFileSync(path.resolve(app.getPath("userData"), "out.log"), err.stack)
                return new Response(null, {status: 404})
            });
        case urlPath === "submissions":
            const formJson = await getFormJson(req);
            await submitChanges(<FormatInfo><unknown>formJson)

            return new Response(null, {status: 302, headers: {'Location': '/changes'}})
        default:
            return new Response(nunjucks.render(`${urlPath}.html`), headers("html"))
    }
}

async function createWindow() {
    protocol.handle("pronom", async req => handler(req).catch(err => {
        const errorPage = nunjucks.render("error.html", {error: err.stack})
        return new Response(errorPage, {status: 200})
    }))
    const win = new BrowserWindow({
        width: 1500,
        height: 1100,
        webPreferences: {
            preload: path.resolve(__dirname, "preload.js"),
        }
    });

    nunjucks.configure([path.resolve(__dirname, "..", 'views'), path.resolve(__dirname, "..", 'node_modules','@nationalarchives','frontend')], {autoescape: true});
    await tokenValid()
        .then(_ => win.loadURL("pronom://localhost/home"))
        .catch(_ => win.loadURL("pronom://localhost/login"));
}

async function createPullRequest(body: { title: string, body: string, head: string }, token: string): Promise<string> {
    const response = await axios.post("https://api.github.com/repos/nationalarchives/pronom-signatures/pulls", { base: 'develop', ...body}, {
        headers: {
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "Authorization": `Bearer ${token}`,
        }
    })
    return response.data.html_url
}

async function getGithubUser() {
    const token = getToken()
    const response = await axios.get("https://api.github.com/user", {
        headers: {
            'Authorization': `Bearer ${token}`
        }
    })
    return {name: response.data.name, email: response.data.email, login: response.data.login};
}

async function generateHelperObjects() {
    const userData = path.resolve(app.getPath("userData"))
    const baseDir = path.resolve(userData, "signature-files");
    const signatureDir = path.resolve(baseDir, 'signatures')
    const jsonById: { [key: string]: string } = {}
    const allActors: { [key: string]: any } = {}
    const actorDir = path.resolve(baseDir, 'actors');
    for (const subDir of ["fmt", "x-fmt"]) {
        const subDirPath = path.resolve(signatureDir, subDir)
        for (const sigFile of fs.readdirSync(subDirPath)) {
            const sigFileJson = JSON.parse(fs.readFileSync(path.resolve(subDirPath, sigFile)).toString())
            jsonById[sigFileJson.fileFormatID] = subDir + '/' + sigFile.split(".")[0]
        }
    }
    for (const actorFile of fs.readdirSync(actorDir)) {
        const actorJson = JSON.parse(fs.readFileSync(path.resolve(actorDir, actorFile)).toString())
        allActors[actorJson.actorId] = actorJson
    }
    fs.writeFileSync(path.resolve(userData, "signatures.json"), JSON.stringify(jsonById))
    fs.writeFileSync(path.resolve(userData, "actors.json"), JSON.stringify(allActors))
}

async function cloneRepo() {
    const dir = path.resolve(app.getPath("userData"), "signature-files");
    if (!fs.existsSync(dir)) {
        await git.clone({fs, http, dir, url: 'https://github.com/nationalarchives/pronom-signatures', 'ref': 'develop'})
        const ref = `signatures-${Date.now()}`
        await git.branch({fs, dir, ref, checkout: true})
    } else {
        const currentBranch = await git.currentBranch({fs, dir})
        console.log(currentBranch)
        if (currentBranch === "develop") {
            const ref = `signatures-${Date.now()}`
            await git.branch({fs, dir, ref, checkout: true})
            console.log(`Created branch ${ref}`)
        }
    }
}

async function tokenValid(): Promise<void> {
    const tokenPath = path.resolve(app.getPath("userData"), "gh_token")
    if (fs.existsSync(tokenPath)) {
        const auth = safeStorage.decryptString(fs.readFileSync(tokenPath))
        return axios.get("https://api.github.com/repos/nationalarchives/pronom-signatures", {
            headers: {
                "Authorization": `Bearer ${auth}`
            }
        }).then(_ => console.log("Token active"))
    } else {
        return Promise.reject("No token provided")
    }
}

async function getDeviceCode(): Promise<IDeviceCode> {
    const params = new URLSearchParams();
    params.append('client_id', CLIENT_ID);
    params.append('scope', 'repo read:org write:org');
    const response = await axios.post('https://github.com/login/device/code', params, {
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Accept': 'application/json',
        }
    })

    return {
        deviceCode: response.data["device_code"],
        userCode: response.data["user_code"],
        url: decodeURIComponent(response.data["verification_uri"]),
        interval: response.data["interval"],
    }
}

ipcMain.handle("wait-for-token", async (event: any, deviceCodeResponse: Partial<IDeviceCode>): Promise<void> => {
    async function tokenReceived(): Promise<boolean> {
        const params = new URLSearchParams();
        params.append('client_id', CLIENT_ID);
        params.append('grant_type', 'urn:ietf:params:oauth:grant-type:device_code');
        params.append("device_code", deviceCodeResponse.deviceCode);
        const response = await axios.post('https://github.com/login/oauth/access_token', params, {
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                'Accept': 'application/json',
            }
        })
        const jsonResponse = response.data
        if (jsonResponse && "access_token" in jsonResponse) {
            const accessToken = jsonResponse["access_token"]
            const encryptedToken = safeStorage.encryptString(accessToken)
            const userDataPath = app.getPath("userData")
            fs.writeFileSync(path.resolve(userDataPath, "gh_token"), encryptedToken)
            return true
        } else {
            return false
        }
    }

    while (true) {
        const tokenIsReceived = await tokenReceived();
        if (tokenIsReceived) {
            return
        } else {
            await new Promise(r => setTimeout(r, deviceCodeResponse.interval * 1000));
        }
    }
})

ipcMain.handle("open-external", async (event: any, url: string) => {
    await shell.openExternal(url);
})

app.whenReady().then(() => {
    cloneRepo()
        .then(() => generateHelperObjects())
        .then(() => createWindow())

});
