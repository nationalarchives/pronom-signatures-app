export interface IDeviceCode {
    deviceCode: string;
    userCode: string;
    url: string;
    interval: number;
}

export interface IPronomApp {
    openExternal: (url: string) => Promise<void>,
    waitForToken: (deviceCode: string, interval: number) => Promise<void>,
}

export interface HelperJson {
    allActors: {[key: string]: any},
    jsonById: {[key: string]: string},
}

export interface FormatInfo {
    puid: string;
    formatName: string;
    formatFamilies: string;
    formatDisclosure: string;
    formatDescription: string;
    formatTypes: string;
    formatNote: string;
    developedBy: string;
    supportedBy: string;
    identifierType: string;
    identifierText: string;
    relationshipType: string;
    relatedFormatName: string;
}

declare global {
    interface Window {
        pronomApp: IPronomApp
    }
}