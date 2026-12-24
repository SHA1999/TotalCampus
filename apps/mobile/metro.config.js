const { request } = require('node:http')
const { getDefaultConfig } = require('expo/metro-config')

const config = getDefaultConfig(__dirname)
const usual = config.resolver.resolveRequest
// React Native needs its own exact React. The shared packages must not bring the website's copy.
config.resolver.resolveRequest = (context, name, platform) => {
  const resolve = usual ?? context.resolveRequest
  const own = /^react(\/|$)/.test(name)
  return resolve(own ? { ...context, originModulePath: __filename } : context, name, platform)
}

// `pnpm start:wifi`: passes the app's calls on to the demo, which only this computer can reach.
if (process.env.TC_APP_WIFI === '1')
  config.server.enhanceMiddleware = (metro) => (req, res, next) => {
    // The map page comes from the demo too, at the same address as on the website.
    if (!/^\/(api|m\/map)\//.test(req.url)) return metro(req, res, next)
    const target = { host: '127.0.0.1', port: 3000, path: req.url, method: req.method }
    const headers = { ...req.headers, host: '127.0.0.1:3000' }
    const call = request({ ...target, headers }, (answer) => {
      res.writeHead(answer.statusCode, answer.headers)
      answer.pipe(res)
    })
    call.on('error', () => res.destroy())
    req.pipe(call)
  }
module.exports = config
