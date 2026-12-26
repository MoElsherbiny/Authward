// Packages the samples import that this repository doesn't install. They have no types here, so
// only the Authward side of those samples is checked. Add a package only when a sample needs it.
declare module '@fabianlars/tauri-plugin-oauth'
declare module '@netlify/functions' {
  export interface Config {
    path?: string
  }
}
declare module '@node-rs/argon2'
declare module '@opentelemetry/api'
declare module '@tauri-apps/plugin-deep-link'
declare module '@tauri-apps/plugin-opener'
declare module '@vercel/functions'
declare module 'cloudflare:workers'
declare module 'electron'
declare module 'expo-clipboard'
declare module 'expo-crypto'
declare module 'expo-local-authentication'
declare module 'expo-router'
declare module 'expo-secure-store'
declare module 'expo-web-browser'
declare module 'react-native-passkey'
declare module 'redis'
