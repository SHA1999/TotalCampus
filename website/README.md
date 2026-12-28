# WeaveForge website

The company site: one static page about WeaveForge and its first product, CampusWeave. It has no build step and is not part of the pnpm workspace, so any static host can serve this folder.

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory website
```

| File              | Purpose                                                                           |
| ----------------- | --------------------------------------------------------------------------------- |
| `index.html`      | All text, and the logo that the hero draws and weaves                             |
| `styles.css`      | Colours (taken from the logo), type, layout and animation                         |
| `site.js`         | The moving threads, the school-year screens, tabs, menu and the enquiry form      |
| `assets/logo.svg` | The animated logo. `logo-still.svg` is the same without motion                    |
| `assets/shots`    | Screens of CampusWeave and its phone app, taken from the demo with fictional data |
| `assets/*.woff2`  | Familjen Grotesk and Funnel Sans, both under the licences in `FONT-LICENSES.txt`  |

## Connect the enquiry form

The form sends nothing until it has somewhere to send to. On `<form id="enquiry">` in `index.html` set one of these:

- `data-endpoint`: an address that accepts a JSON `POST` with `topic`, `name`, `email` and `message`, and answers with a 2xx status.
- `data-email`: an inbox. The form then opens the visitor's email app with the message filled in.

## Motion

Everything that moves by itself stops with **Pause motion**, when the hero is off screen, and for visitors whose device asks for less motion. The bus map screen shows OpenStreetMap data, so keep its credit line visible.
