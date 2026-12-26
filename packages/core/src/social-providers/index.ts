/**
 * First-party OAuth providers. Import from `@authward/core/social-providers` and pass
 * them to `socialProviders`.
 */

export { type AmazonOptions, amazon } from './amazon'
export { type AppleOptions, apple } from './apple'
export { type AppleKey, appleClientSecret } from './apple-secret'
export { type AsanaOptions, asana } from './asana'
export { type AtlassianOptions, atlassian } from './atlassian'
export { type CognitoOptions, cognito } from './cognito'
export { type DiscordOptions, discord } from './discord'
export { type DropboxOptions, dropbox } from './dropbox'
export {
  FACEBOOK_VERSION,
  FACEBOOK_VERSION_EXPIRES,
  type FacebookOptions,
  facebook,
} from './facebook'
export { type FigmaOptions, figma } from './figma'
export { type GitHubOptions, github } from './github'
export { type GitLabOptions, gitlab } from './gitlab'
export { type GoogleOptions, google } from './google'
export { type HuggingFaceOptions, huggingface } from './huggingface'
export { type KakaoOptions, kakao } from './kakao'
export { type LineOptions, line } from './line'
export { type LinearOptions, linear } from './linear'
export { type LinkedInOptions, linkedin } from './linkedin'
export { type MicrosoftAuthority, type MicrosoftOptions, microsoft } from './microsoft'
export { type NotionOptions, notion } from './notion'
export { type PayPalOptions, paypal } from './paypal'
export { type RedditOptions, reddit } from './reddit'
export { type RobloxOptions, roblox } from './roblox'
export { type SalesforceOptions, salesforce } from './salesforce'
export { httpsOrigin, oidcProfile, profileFromClaims, record, text } from './shared'
export { type SlackOptions, slack } from './slack'
export { type SpotifyOptions, spotify } from './spotify'
export { type TikTokOptions, tiktok } from './tiktok'
export { type TwitchOptions, twitch } from './twitch'
export { type VercelOptions, vercel } from './vercel'
export { type XOptions, x } from './x'
export { type ZoomOptions, zoom } from './zoom'
