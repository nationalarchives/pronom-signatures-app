import * as nunjucks from "nunjucks";
import {getHelperObjects} from "./utils";
import path from "path";
import {app} from "electron";
import fs from "fs";
import {FormatInfo} from "../interface";

export async function submitChanges(formatInfo: FormatInfo): Promise<void> {
    const {jsonById} = await getHelperObjects()
    const splitPuid = `${formatInfo.puid}.json`.split("/")
    const filePath = path.resolve(app.getPath("userData"), "signature-files", "signatures", ...splitPuid)
    const fileJson = JSON.parse(fs.readFileSync(filePath).toString())
    if (formatInfo.formatName.length > 0) {
        fileJson.formatName = formatInfo.formatName
    }
    if (formatInfo.formatDescription.length > 0) {
        fileJson.formatDescription = formatInfo.formatDescription
    }
    if (formatInfo.formatFamilies.length > 0) {
        fileJson.formatFamilies = formatInfo.formatFamilies
    }
    if (formatInfo.formatDisclosure.length > 0) {
        fileJson.formatDisclosure = formatInfo.formatDisclosure
    }
    if (formatInfo.formatTypes.length > 0) {
        fileJson.formatTypes = formatInfo.formatTypes
    }
    if (formatInfo.formatNote.length > 0) {
        fileJson.formatNote = formatInfo.formatNote
    }
    if (formatInfo.identifierType.length > 0 && formatInfo.identifierText.length > 0) {
        const {identifierType, identifierText} = formatInfo
        const currentIdentifiers: { identifierText: string, identifierType: string }[] = fileJson.identifiers
        currentIdentifiers.push({identifierType, identifierText})
        fileJson.identifiers = currentIdentifiers
    }

    if (formatInfo.relationshipType.length > 0 && formatInfo.relatedFormatName.length > 0) {
        const {relationshipType, relatedFormatName} = formatInfo
        const currentRelationships: {
            relationshipType: string,
            relatedFormatName: string,
            relatedFormatId: number
        }[] = fileJson.relationships
        const relatedFormatId = +Object.entries(jsonById).filter((sigEntry) => sigEntry[1] == relatedFormatName)[0][0]
        currentRelationships.push({relationshipType, relatedFormatName, relatedFormatId})
        fileJson.relationships = currentRelationships
    }
    if (formatInfo.developedBy.length > 0 && formatInfo.developedBy != "0") {
        fileJson.developedBy = +formatInfo.developedBy
    }
    if (formatInfo.supportedBy.length > 0 && formatInfo.supportedBy != "0") {
        fileJson.supportedBy = +formatInfo.supportedBy
    }
    fs.writeFileSync(filePath, JSON.stringify(fileJson, null, 2))
}

export async function createEditPage(puid: string) {
    const json = await getJson(puid)
    const {jsonById, allActors} = await getHelperObjects()
    const modifyData = await buildModifyData(json, jsonById, allActors, puid)
    return nunjucks.render("edit.html", modifyData)
}

async function getJson(puid: string) {
    const userData = path.resolve(app.getPath("userData"))
    const filePath = path.resolve(userData, "signature-files", "signatures", ...`${puid}.json`.split("/"));
    return JSON.parse(fs.readFileSync(filePath, "utf8").toString())
}

type JsonData = { [key: string]: any }
type JsonById = { [id: string]: any }

function strForAttr(attr: string, jsonData: JsonData): string {
    return jsonData[attr] !== undefined && jsonData[attr] !== null ? jsonData[attr] : ''
}

const identifierTypeNames = [
    'PUID', 'Other', 'GDFR Format Identifier', 'MIME', 'TOM Identifier', 'GDFRClass',
    'GDFRRegistry', 'URL', 'Apple Uniform Type Identifier',
    'Library of Congress Format Description Identifier', 'Wikidata QID Identifier'
]

const relationshipTypeNames = [
    'Other', 'Is subsequent version of', 'Is previous version of', 'Is subtype of',
    'Is supertype of', 'Can contain', 'Can be contained by', 'Has priority over',
    'Equivalent to'
]

function getTypes(typeNames: string[]): { text: string, value: string }[] {
    const types = typeNames.map(x => ({ text: x, value: x })).sort((a, b) => a.text.localeCompare(b.text))
    types.unshift({ text: '', value: '' })
    return types
}

const relationshipTypes = getTypes(relationshipTypeNames)
const identifierTypes = getTypes(identifierTypeNames)

function buildModifyData(
    jsonData: JsonData,
    jsonById: JsonById,
    allActors: {[key: string]: {name: string}},
    puid?: string
): any {
    const actorSelect: {text: string; value: string }[] = [{'text': '', 'value': '0'}]
    for (const [id, actor] of Object.entries(allActors)) {
        actorSelect.push({text: actor['name'], value: id})
    }
    actorSelect.sort((a, b) => a.text.localeCompare(b.text))

    const relationships: { puid: any, type: string }[] = []
    if ('relationships' in jsonData && Array.isArray(jsonData.relationships)) {
        for (const relationship of jsonData.relationships) {
            const relatedFormat = jsonById[relationship.relatedFormatID]
            const relationshipType = relationship.relationshipType
            relationships.push({ puid: relatedFormat, type: relationshipType })
        }
    }

    const modifyData: any = {
        name: strForAttr("formatName", jsonData),
        families: strForAttr("formatFamilies", jsonData),
        disclosure: strForAttr("formatDisclosure", jsonData),
        description: strForAttr("formatDescription", jsonData),
        formatTypes: strForAttr("formatTypes", jsonData),
        identifiers: jsonData.identifiers ?? [],
        relationships,
        identifierTypes,
        relationshipTypes,
        source: strForAttr("provenanceCompoundName", jsonData),
        note: strForAttr("formatNote", jsonData),
        developedBy: jsonData.developedBy ?? 0,
        supportedBy: jsonData.supportedBy ?? 0
    }

    const changeType = 'edit'

    if (puid) {
        modifyData.puid = puid
    }
    modifyData.developedBy = modifyData.developedBy.toString()
    modifyData.supportedBy = modifyData.supportedBy.toString()
    return {result: modifyData, actors: actorSelect, changeType}
}