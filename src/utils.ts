import {HelperJson} from "../interface";
import path from "path";
import {app} from "electron";
import fs from "fs";

export async function getHelperObjects(): Promise<HelperJson> {
    const signatureJsonPath = path.resolve(app.getPath("userData"), "signatures.json")
    const allActorsPath = path.resolve(app.getPath("userData"), "actors.json")
    return {
        jsonById: JSON.parse(fs.readFileSync(signatureJsonPath).toString()),
        allActors: JSON.parse(fs.readFileSync(allActorsPath).toString())
    }
}