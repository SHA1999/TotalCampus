export type WebPageProps = {
  title: string
  source: { uri: string } | { html: string; baseUrl: string }
  // True when the app itself takes this address, so the page does not open it.
  leave?: (url: string) => boolean
  // What the page sent with `ReactNativeWebView.postMessage`.
  told?: (text: string) => void
  close: () => void
}

// The address that opens an app on the phone. Android pages can wrap it as
// `intent://pay?…#Intent;scheme=upi;package=…;end`, which only a browser understands.
// Pages may not open a file or run a script this way.
export function outsideAddress(url: string) {
  const [, rest, extras] = /^intent:(?:\/\/)?([^#]*)#Intent;(.*)$/i.exec(url) ?? []
  const scheme = extras?.split(';').find((x) => x.startsWith('scheme='))
  const address = extras === undefined ? url : scheme && scheme.slice(7) + '://' + rest
  if (!address || !/^[a-z][a-z0-9+.-]*:/i.test(address)) return
  return /^(file|content|javascript|intent|data|blob|about|https?):/i.test(address)
    ? undefined
    : address
}
