window.onload = async () => {
    const deviceCodeLink = document.getElementById("device-code-link")
    const deviceCode: HTMLInputElement = <HTMLInputElement>document.getElementById("device-code")
    const interval: HTMLInputElement = <HTMLInputElement>document.getElementById("interval")
    deviceCodeLink.onclick = async (event: Event) => {
        event.preventDefault()
        await window.pronomApp.openExternal((event.target as HTMLAnchorElement).href)
        await window.pronomApp.waitForToken(deviceCode.value, +interval.value)
        window.location.href = "pronom://localhost/home"
    }
}
