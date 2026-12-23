const { getDefaultConfig } = require('expo/metro-config')

const config = getDefaultConfig(__dirname)
const usual = config.resolver.resolveRequest
// React Native needs its own exact React. The shared packages must not bring the website's copy.
config.resolver.resolveRequest = (context, name, platform) => {
  const resolve = usual ?? context.resolveRequest
  const own = /^react(\/|$)/.test(name)
  return resolve(own ? { ...context, originModulePath: __filename } : context, name, platform)
}
module.exports = config
