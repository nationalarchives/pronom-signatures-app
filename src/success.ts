window.onload = async () => {
    const prLink = document.getElementById("pr-link")
    prLink.onclick = async (event: Event) => {
        event.preventDefault()
        await window.pronomApp.openExternal((event.target as HTMLAnchorElement).href)
    }
}
