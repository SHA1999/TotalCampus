# WeaveForge website

The company site: one static page about WeaveForge and its first product, CampusWeave. It has no build step and is not part of the pnpm workspace, so any static host can serve this folder.

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory website
```

| File                 | Purpose                                                                            |
| -------------------- | ---------------------------------------------------------------------------------- |
| `index.html`         | All text, and the line drawing of the school                                       |
| `styles.css`         | Colours, type, layout and animation                                                |
| `site.js`            | The moving waves and strands, the school-year screens, tabs, menu and enquiry form |
| `assets/logo.svg`    | The animated logo. `logo-still.svg` is the same without motion                     |
| `assets/shots`       | Screens of CampusWeave and its phone app, taken from the demo with fictional data  |
| `assets/inter.woff2` | Inter, under the licence in `FONT-LICENSES.txt`                                    |

## Connect the enquiry form

The form sends nothing until it has somewhere to send to. On `<form id="enquiry">` in `index.html` set one of these:

- `data-endpoint`: an address that accepts a JSON `POST` with `topic`, `name`, `email` and `message`, and answers with a 2xx status.
- `data-email`: an inbox. The form then opens the visitor's email app with the message filled in.

## Motion

Everything that moves by itself stops with **Pause motion** and for visitors whose device asks for less motion. The waves also stop when they are off screen. The bus map screen shows OpenStreetMap data, so keep its credit line visible. The waves draw fewer lines on a device that cannot keep up.
