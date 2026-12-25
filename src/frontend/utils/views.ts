// The two phone/tablet pages offered in the Views popup; both are existing web servers
type Settings = { disabled: { [id: string]: unknown }; data: { [id: string]: any }; ports: { [id: string]: unknown } }

export function viewCards(host: string, { disabled, data, ports }: Settings) {
    const url = (id: string, port: number) => `http://${host}:${Number(ports[id]) || port}`
    const password: string = data.remote?.password || ""
    return [
        {
            id: "controller",
            name: "Preacher view",
            help: "Open in the tablet's web browser (the old Android app does not work with this version). Current and next slide, Previous, Next, Clear.",
            url: url("controller", 5512),
            on: disabled.controller === false,
            password: data.controller?.pin ? `PIN: ${data.controller.pin}` : "",
            warning: ""
        },
        {
            id: "remote",
            name: "Operator view",
            help: "Scan on the operator's phone or tablet: shows, slides, scripture, Clear.",
            url: url("remote", 5510),
            on: disabled.remote !== true,
            password: password ? `Password: ${password}` : "No password",
            warning: password ? "" : "Anyone on this Wi-Fi can control the whole service."
        }
    ]
}
