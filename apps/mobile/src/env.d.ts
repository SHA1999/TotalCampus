declare module '*.svg' {
  const picture: { src: string }
  export default picture
}
interface ImportMetaEnv {
  readonly INSTALLED: boolean
  readonly VERSION: string
  readonly HOME_SERVER: string
  readonly TEST_BUILD: boolean
}
