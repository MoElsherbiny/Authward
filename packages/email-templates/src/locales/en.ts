import type { LocaleDefinition } from './types'

const ignore = "If you didn't ask for this, you can ignore this email."
const notYou = "If this wasn't you, reset your password and contact {appName} support right away."

/** English. */
export const en: LocaleDefinition = {
  code: 'en',
  dir: 'ltr',
  messages: {
    common: {
      greeting: 'Hi {name},',
      greetingNoName: 'Hi,',
      linkFallback: "If the button doesn't work, copy this link into your browser:",
      footer: 'Sent by {appName}',
    },
    emails: {
      verifyEmail: {
        subject: 'Confirm your email for {appName}',
        preheader: 'One click to confirm your email address.',
        heading: 'Confirm your email',
        body: ['Confirm that this is your email address to finish setting up your account.'],
        action: 'Confirm email',
        expiry: 'This link works for {minutes} minutes.',
        footnote: ignore,
      },
      magicLink: {
        subject: 'Your sign-in link for {appName}',
        preheader: 'Use this link to sign in.',
        heading: 'Sign in to {appName}',
        body: ['Use the button below to sign in. The link works once.'],
        action: 'Sign in',
        expiry: 'This link works for {minutes} minutes.',
        footnote: ignore,
      },
      otp: {
        subject: '{code} is your {appName} code',
        preheader: 'Your one-time code is inside.',
        heading: 'Your code',
        body: ['Enter this code to continue. Never share it with anyone.'],
        expiry: 'This code works for {minutes} minutes.',
        footnote: ignore,
      },
      passwordReset: {
        subject: 'Reset your {appName} password',
        preheader: 'Use this link to choose a new password.',
        heading: 'Reset your password',
        body: ['Someone asked to reset the password for your account.'],
        action: 'Choose a new password',
        expiry: 'This link works for {minutes} minutes.',
        footnote: ignore,
      },
      invitation: {
        subject: '{inviterName} invited you to {organizationName}',
        preheader: 'Join {organizationName} on {appName}.',
        heading: 'Join {organizationName}',
        body: ['{inviterName} invited you to join {organizationName} as {role}.'],
        action: 'Accept the invitation',
        expiry: 'This invitation works for {days} days.',
        footnote: "If you weren't expecting this invitation, you can ignore this email.",
      },
      newDevice: {
        subject: 'New sign-in to your {appName} account',
        preheader: 'We noticed a sign-in from a new device.',
        heading: 'New sign-in',
        body: ['Your account was used to sign in on {device}.', 'When: {time}. Where: {location}.'],
        action: 'Review your sessions',
        footnote: notYou,
      },
      passwordChanged: {
        subject: 'Your {appName} password was changed',
        preheader: 'Your password was just changed.',
        heading: 'Password changed',
        body: ['The password for your account was changed.'],
        footnote: notYou,
      },
      emailChangeRequested: {
        subject: 'A request to change your {appName} email',
        preheader: 'Someone asked to change the email on your account.',
        heading: 'Email change requested',
        body: ['Someone asked to change the email on your account to {newEmail}.'],
        footnote: notYou,
      },
      changeEmailConfirmation: {
        subject: 'Confirm changing your {appName} email',
        preheader: 'Confirm that you want to change your email address.',
        heading: 'Confirm your email change',
        body: [
          'Someone asked to change the email on your account to {newEmail}. Use the button below to confirm this change.',
        ],
        action: 'Confirm email change',
        expiry: 'This link works for {minutes} minutes.',
        footnote: notYou,
      },
      emailChanged: {
        subject: 'Your {appName} email was changed',
        preheader: 'The email on your account was changed.',
        heading: 'Email changed',
        body: ['The email on your account is now {newEmail}.'],
        footnote: notYou,
      },
      accountLinked: {
        subject: 'A new way to sign in to {appName}',
        preheader: 'A sign-in provider was linked to your account.',
        heading: 'Sign-in provider linked',
        body: ['Your account can now be opened by signing in with {provider}.'],
        footnote: notYou,
      },
      accountUnlinked: {
        subject: 'A way to sign in to {appName} was removed',
        preheader: 'A sign-in provider was removed from your account.',
        heading: 'Sign-in provider removed',
        body: ['Signing in with {provider} no longer opens your account.'],
        footnote: notYou,
      },
      deleteAccount: {
        subject: 'Confirm deleting your {appName} account',
        preheader: 'Confirm that you want to delete your account.',
        heading: 'Delete your account',
        body: [
          'Someone asked to delete your account. This removes your data and cannot be undone.',
        ],
        action: 'Delete my account',
        expiry: 'This link works for {minutes} minutes.',
        footnote: 'If you want to keep your account, ignore this email and nothing changes.',
      },
      accountDeleted: {
        subject: 'Your {appName} account was deleted',
        preheader: 'Your account and its data were deleted.',
        heading: 'Account deleted',
        body: ['Your account was deleted. Thank you for using {appName}.'],
        footnote: "If you didn't do this, contact {appName} support right away.",
      },
    },
  },
}
