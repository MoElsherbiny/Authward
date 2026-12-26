import type { Messages } from '../../strings'

/** German wording for sign-in options, confirmations and requests from other programs. */
export const deFlows: Messages = {
  'errors.accessDenied':
    'Die Anmeldung wurde abgebrochen. Versuchen Sie es noch einmal oder wählen Sie einen anderen Weg.',
  'errors.startAgain':
    'Diese Anmeldung hat zu lange gedauert oder wurde in einem anderen Browser geöffnet. Beginnen Sie von vorn.',
  'errors.providerFailed':
    'Dieser Dienst konnte Sie nicht anmelden. Versuchen Sie es noch einmal oder wählen Sie einen anderen Weg.',
  'errors.providerNoEmail':
    'Dieses Konto hat keine E-Mail-Adresse freigegeben, daher können wir es hier nicht verwenden.',
  'errors.providerOtherEmail': 'Dieses Konto verwendet eine andere E-Mail-Adresse als dieses hier.',
  'errors.accountNotLinked':
    'Sie haben bereits ein Konto mit dieser E-Mail-Adresse. Melden Sie sich wie bisher an und verbinden Sie dieses dann in Ihren Einstellungen.',
  'errors.accountAlreadyLinked':
    'Dieses Konto ist hier bereits mit einer anderen Person verbunden.',
  'errors.ssoNotFound':
    'Wir haben für diese E-Mail-Adresse kein Single Sign-on gefunden. Prüfen Sie die Adresse oder fragen Sie Ihre Administration.',
  'errors.ssoEmail':
    'Die Anmeldung Ihres Unternehmens hat eine E-Mail-Adresse verwendet, die hier nicht erlaubt ist.',
  'errors.phoneNotAllowed': 'An diese Nummer können wir keine Codes senden.',
  'errors.confirmIdentity': 'Bestätigen Sie, dass Sie es sind, um fortzufahren.',
  'errors.passwordAlreadySet': 'Ihr Konto hat bereits ein Passwort. Ändern Sie es stattdessen.',
  'errors.tokenStorage':
    'Dieses Gerät konnte Ihre Anmeldung nicht speichern. Wenden Sie sich an den Support der App.',
  'errors.invalidUserCode':
    'Der Code ist nicht richtig oder abgelaufen. Prüfen Sie den Code auf Ihrem Gerät.',
  'errors.rateLimitedMinutes':
    'Zu viele Anfragen. Warten Sie {count} Minuten und versuchen Sie es noch einmal.',
  'errors.rateLimitedMinutes_one':
    'Zu viele Anfragen. Warten Sie {count} Minute und versuchen Sie es noch einmal.',
  'fields.invalidPhone':
    'Geben Sie die Nummer mit Ländervorwahl ein, zum Beispiel +1 555 123 4567.',
  'notices.passwordSet': 'Ihr Passwort ist festgelegt. Sie können sich jetzt damit anmelden.',
  'notices.deleteScheduled':
    'Ihr Konto wird nach einer Wartezeit gelöscht. Melden Sie sich vorher an, um es zu behalten.',
  'labels.retryIn': 'Sie können es in {time} noch einmal versuchen.',
  'labels.or': 'oder',
  'labels.emailOrUsername': 'E-Mail oder Benutzername',
  'labels.username': 'Benutzername',
  'labels.phone': 'Telefonnummer',
  'labels.workEmail': 'Geschäftliche E-Mail',
  'labels.deviceCode': 'Code auf Ihrem Gerät',
  'labels.requestedAt': 'Angefragt um',
  'labels.ipAddress': 'Von der Adresse',
  'labels.program': 'Vom Programm',
  'labels.goesTo': 'Sie gelangen zu',
  'labels.resource': 'Zur Nutzung von',
  'labels.vouchedBy': 'Bekannt durch',
  'actions.continueWith': 'Weiter mit {provider}',
  'actions.usePasskey': 'Passkey verwenden',
  'actions.useEmailLink': 'Anmeldelink per E-Mail erhalten',
  'actions.useEmailCode': 'Code per E-Mail erhalten',
  'actions.usePhone': 'Code per SMS erhalten',
  'actions.useSso': 'Single Sign-on verwenden',
  'actions.otherOptions': 'Andere Anmeldemethoden',
  'actions.changePhone': 'Andere Nummer verwenden',
  'actions.resendVerification': 'Bestätigungs-E-Mail erneut senden',
  'actions.verifyEmail': 'E-Mail-Adresse bestätigen',
  'actions.choosePassword': 'Passwort festlegen',
  'actions.tryAgain': 'Noch einmal versuchen',
  'actions.confirm': 'Bestätigen',
  'actions.sendEmailCode': 'Code an meine E-Mail-Adresse senden',
  'actions.sendTextCode': 'Code an mein Telefon senden',
  'actions.allow': 'Erlauben',
  'actions.deny': 'Nicht erlauben',
  'actions.approveDevice': 'Ja, Gerät anmelden',
  'actions.denyDevice': 'Nein, das war ich nicht',
  'actions.stay': 'Angemeldet bleiben',
  'actions.otherAccount': 'Anderes Konto verwenden',
  'titles.phoneOtp': 'Per Telefon anmelden',
  'titles.sso': 'Single Sign-on',
  'titles.stepUp': 'Bestätigen Sie, dass Sie es sind',
  'titles.reauthenticate': 'Melden Sie sich erneut an',
  'titles.setPassword': 'Legen Sie ein Passwort fest',
  'titles.passwordSet': 'Passwort festgelegt',
  'titles.deletionScheduled': 'Ihr Konto wird gelöscht',
  'titles.requestFailed': 'Das konnte nicht geladen werden',
  'titles.requestInvalid': 'Diese Anfrage funktioniert nicht',
  'titles.consent': '{app} möchte Ihr Konto verwenden',
  'titles.logout': 'Abmelden?',
  'titles.logoutFrom': 'Für {app} abmelden?',
  'titles.signedOut': 'Sie sind abgemeldet',
  'titles.redirecting': 'Sie werden weitergeleitet…',
  'titles.device': 'Auf einem anderen Gerät anmelden',
  'titles.deviceReview': 'Sind Sie das?',
  'titles.deviceApproved': 'Ihr Gerät ist angemeldet',
  'titles.deviceDenied': 'Die Anmeldung wurde abgelehnt',
  'methods.passkey': 'Passkey',
  'hints.passkey': 'Verwenden Sie den Passkey, den Sie Ihrem Konto hinzugefügt haben.',
  'hints.phoneOtp': 'Geben Sie den Code ein, den wir an Ihr Telefon gesendet haben.',
  'hints.sso':
    'Geben Sie Ihre geschäftliche E-Mail-Adresse ein. Wir bringen Sie dann zur Anmeldeseite Ihres Unternehmens.',
  'hints.stepUp': 'Geben Sie einen Code aus Ihrer Authenticator-App oder einen Backup-Code ein.',
  'hints.reauthenticate':
    'Ihre letzte Anmeldung ist eine Weile her. Melden Sie sich erneut an und wiederholen Sie dann diesen Schritt.',
  'hints.setPassword':
    'Fügen Sie ein Passwort hinzu, damit Sie sich auch ohne den bisher verwendeten Dienst anmelden können.',
  'hints.invitationSignIn':
    'Melden Sie sich mit der E-Mail-Adresse an, an die die Einladung ging, oder erstellen Sie damit ein Konto.',
  'hints.requestInvalid':
    'Sie ist vielleicht abgelaufen oder wurde schon verwendet. Gehen Sie zurück zur App und beginnen Sie von vorn.',
  'hints.consentScopes': 'Die App kann dann:',
  'hints.consentUnverified':
    'Diese App hat sich hier selbst eingetragen und niemand hat ihren Namen geprüft. Erlauben Sie den Zugriff nur, wenn Sie die App kennen.',
  'hints.consentOnDevice':
    'Die Antwort geht an ein Programm auf diesem Gerät, und jedes Programm könnte unter diesem Namen anfragen. Erlauben Sie den Zugriff nur, wenn Sie das gerade selbst gestartet haben.',
  'hints.logout':
    'Sie werden hier und in den Apps abgemeldet, die Sie von hier aus geöffnet haben.',
  'hints.device': 'Geben Sie den Code ein, den Ihr Gerät anzeigt.',
  'hints.deviceReview':
    '{app} möchte sich mit Ihrem Konto anmelden. Fahren Sie nur fort, wenn Sie das gerade eben gestartet haben und Ihr Gerät diesen Code anzeigt.',
  'hints.deviceApproved': 'Sie können zu Ihrem Gerät zurückkehren und diese Seite schließen.',
  'hints.deviceDenied': 'Es wurde nichts angemeldet. Sie können diese Seite schließen.',
  'scopes.openid': 'Wissen, wer Sie sind',
  'scopes.profile': 'Ihren Namen und Ihr Bild sehen',
  'scopes.email': 'Ihre E-Mail-Adresse sehen',
  'scopes.phone': 'Ihre Telefonnummer sehen',
  'scopes.address': 'Ihre Anschrift sehen',
  'scopes.offline_access': 'Zugriff behalten, während Sie nicht da sind',
}
