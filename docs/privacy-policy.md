# Kopiyka Budget — Privacy Policy

_Last updated: 15 December 2026_

Kopiyka Budget ("Kopiyka", the app) is an open-source app published by **Oleksandr
Kytsiuk-Horbunov**, a private individual ("the developer"). The source code and the issue tracker
are at the repository linked below.

**The developer does not collect personal data through Kopiyka.** The app has no account and no
server of its own. What you enter stays on your devices and in your own iCloud, and is not sent to
the developer, who has no means in the app to see it. This page explains where your data lives,
what the app asks your permission for, and the few occasions when something does leave your phone.

This page describes the app as built on the date above. Software can have defects; if the app ever
behaves differently from this page, please report it (see "Contact") and it will be corrected.

This policy covers the app on iPhone, iPad and Apple Watch, its widgets and Shortcuts actions, and
this website. "Your phone" below means whichever of your devices runs it.

## What Kopiyka is

Kopiyka is a personal finance app for iPhone, iPad and Apple Watch. You record what you spend and earn,
set budgets, and look at your own numbers. Everything happens on your device.

It is a record-keeping tool, **not financial advice**. Nothing it shows you — a budget, an insight,
a forecast, a total — is a recommendation, and decisions about your money are yours. The
[Terms of Use](terms-of-use.md) say more.

## Who is responsible for what

The developer does not process the data you keep in Kopiyka, and is neither its controller nor its
processor: it is stored and handled only on your devices and in your own iCloud. When you record
information about yourself, or about friends you split bills with, for your own personal or
household purposes, the EU's General Data Protection Regulation (GDPR) generally does not apply to
that record (Article 2(2)(c)). If you use the app for a business, you are the controller of what you
record in it.

The developer is the controller only of the little described under "If you contact the developer"
and "TestFlight" below.

## What it stores, and where

| What | Where it lives |
|---|---|
| Accounts (deposits included), transactions, categories, tags, budgets, trips and events, recurring rules, debts, notes, and your preferences | A database file on your device, in a container that only Kopiyka's own parts can open (the "App Group"): the app, its widgets, its Apple Watch app and its Shortcuts actions |
| Where an entry was made, if you turn location on, and a "home" location if you set one | The same database |
| What a bank notification said, if you set up the Shortcuts automation (amount, shop, the last digits of an account or card) | The same database |
| The last 300 notifications the automation could not turn into an entry, so you can see what it missed | A file in the App Group, not included in backups; you can view, export or clear it in Settings |
| Friends you split bills with: the name you typed or picked from Contacts, and what each owes | The same database |
| Receipt photos you attach, an event's cover picture, and backups when iCloud Drive is off | Files in the app's own Documents folder on your device |
| The text read from a receipt photo | A cache on your device, which iOS may empty at any time; it is read again when needed |
| Backups (on unless you turn them off in Settings → Data management) | **Your own iCloud Drive**, in a folder named **Kopiyka** — visible to you in the Files app. This is your Apple Account's storage, not the developer's. With iCloud Drive turned off, backups stay in the app's folder on the device instead. |

Nothing on that list is sent to the developer of Kopiyka, or to anyone else, except as described
under "What leaves your phone" below.

**Your other devices.** If you use Kopiyka on more than one device signed in to the same Apple
Account, each device reads the backups the others write to that iCloud Drive folder and merges them
into its own data, so they stay in step. This is on by default and can be turned off in Settings →
Data management ("Merge from other devices"). It happens through your iCloud Drive; nothing passes
through the developer.

Like every app's data, Kopiyka's is also included in the backups iOS makes of your whole device
(iCloud Backup, or a backup to a computer), if you have those turned on. Those are Apple's and
yours; the developer has no access to them.

## What Kopiyka does not do

- No accounts, no sign-in, no profile.
- No analytics, no usage statistics, no crash reporting service of its own.
- No advertising, no advertising identifier (IDFA), no trackers or tracking SDKs — the app does not show the App Tracking Transparency prompt because there is nothing to ask permission for.
- No third-party software development kits that collect data.
- **No connection to your bank.** Kopiyka has no banking API, no card credentials, and no access
  to your bank account. See the section on Shortcuts below for what it does instead.
- No push notification server. Every notification the app shows is scheduled on your own phone.
- No reading of your clipboard. Kopiyka only *writes* to it, when you tap a button to copy text.
- No selling or sharing of your data: the developer does not have it.

## What leaves your phone

What you enter is not sent to the developer. Kopiyka itself makes only the requests below, each
only when you use the feature it belongs to. None of them carries an account, a device identifier,
or anything you recorded beyond what is described. Like any app's request on the internet, each one
shows the service it goes to your IP address and the app's name and version with your iOS version
(the standard "User-Agent"), which that service handles under its own policy; the provider of your
network or DNS also sees which address is asked.

To the extent the developer is responsible for these requests at all, they rest on Article 6(1)(f)
GDPR: each is needed for the feature you are using, and nothing beyond the request itself and the
technical details above is sent.

**Exchange rates.** When the app needs to convert between two currencies and has no rate stored
for that day — an entry in another currency, a transfer between accounts in different currencies,
totals across accounts in several currencies, a trip abroad — it asks **api.frankfurter.dev**, a
free public service that publishes the European Central Bank's reference rates, and, when that
service does not have the rate or cannot be reached, **api.nbp.pl**, the National Bank of Poland's
public rate table. Each request contains only currency codes and, when a past day is needed, a
date: no amount, nothing else. Rates are stored on your phone so the same day is not asked for
twice, and offline the app falls back to the last rate it knows. If you only use one currency, this
does not happen.

**A website's icon.** A recurring payment can wear the icon of the website that charges it. When
you open the icon picker for a payment whose name contains a web address ("NETFLIX.COM"), or when
you type an address into the picker ("netflix.com"), Kopiyka downloads that website's own icon, the
way a browser would: the home page, then the usual icon files. The request goes to that website,
and to wherever it sends the app for its icon (often a content-delivery network). Only public HTTPS
addresses are asked, without cookies. This can happen each time you open the picker for such a
payment, until you choose an icon; once you do, it is kept in your database and not fetched again.
No icon service of the developer's sits in between. If none of your recurring payments names a
website and you do not type one there, this does not happen.

**Maps and place names (Apple).** With location turned on, a place name for an entry, the city or
country you are in (to suggest a trip's currency), and the position of an address printed on a
receipt are looked up through Apple's own maps service. Whether or not location is on, choosing a
place yourself on the map — searching for one, or dropping a pin — asks the same service, and
showing a map, on the spending map or the place picker, loads Apple Maps for the area on screen.
All of this goes to Apple, under Apple's privacy policy, not to the developer. With location off and
no map opened, none of it happens.

**Reading receipts and notifications stays on the phone.** The text on a receipt photo is read with
Apple's on-device text recognition, and its lines are understood by Apple's on-device model where
your iPhone has one. A bank notification handed over by your Shortcuts automation is read the same
way. Neither leaves the device.

## Apple's own services

Kopiyka is built on parts of iOS that Apple runs under its own privacy policy:

- **iCloud Drive**, for backups and for merging between your devices (see "Keeping your data safe"
  below).
- **Siri and Shortcuts.** If you log an entry by speaking to Siri, Apple processes the request as
  it does any Siri request. Kopiyka receives only the result: the amount, category or account.
- **WatchConnectivity**, Apple's link between your paired iPhone and Apple Watch.
- **The App Store.** Apple tells the developer aggregated figures such as how many times the app
  was downloaded, by country. If you turned on **Share With App Developers** (Settings → Privacy &
  Security → Analytics & Improvements), Apple may also share crash reports and aggregated usage
  statistics with the developer. These come from iOS, not from Kopiyka, and are not designed to
  contain anything you entered in the app. You can turn this off at any time in that same setting.
  The developer uses them only to find and fix problems.

## TestFlight

If you test a pre-release version through Apple's TestFlight, Apple gives the developer your name
and email address if you were invited by email, your device model and iOS version, how often the
beta is installed, opened and crashes, and any feedback, screenshots or crash reports you choose to
send (with the device details Apple attaches to them). The developer uses this only to run the beta
and fix problems, on the basis of the legitimate interest in testing the app (Article 6(1)(f) GDPR),
and deletes it when the beta ends or within 12 months, whichever is sooner. Apple keeps its own
copy under its privacy policy. Your rights over it are the same as under "If you contact the
developer".

## Permissions

Each of these is optional. Kopiyka works without any of them, and you can change your mind at any
time in the iOS Settings app.

- **Location (while using the app).** Off until you turn it on, and not used in the background.
  When enabled, Kopiyka records where your phone is, approximately, when you log an entry, and uses
  it to suggest the category you last chose at that same place — so the coffee shop you visit every
  week fills itself in. The position is written into your own database on the phone, and travels
  with your backups and exports like the rest of the entry. It is not sent to the developer; only
  the lookups described above go to Apple. You can also set a "home" location, where no suggestion
  is made because anything can be bought there.
- **Camera.** Used only to photograph a receipt and attach it to a transaction. The microphone is
  not used.
- **Photo library.** Used only to attach a receipt picture you have already taken, or to choose a
  picture as a recurring payment's icon or an event's cover. The app receives only the picture you pick.
- **Contacts.** Kopiyka does not read your address book. "From Contacts", when you add a friend to
  split a bill with, opens Apple's own contact picker: the app receives only the one contact you
  tap, keeps that person's name (and the contact's identifier, to recognise them next time) and
  nothing else.
- **Notifications.** Used only for notices scheduled or posted on your own device: a recurring
  payment coming up, a debt or a deposit falling due, payments waiting to be checked, and the
  payments your Shortcuts automation has just logged.

## The Shortcuts automation (beta)

iOS does not give an app your card transactions. What it does allow is an automation you build
yourself in Apple's Shortcuts app: when your bank's app shows you a notification about a payment,
the automation hands that notification to Kopiyka.

Kopiyka reads the amount, the shop or sender, the last digits of the card or account, the balance
and the time **out of that text, on your device**, and saves an entry for you to review. The
notification text is kept with the entry, so you can see what the bank said, and is not sent
anywhere. The app still has no link to your bank — it is reading a message your phone already
received.

If you add Shortcuts' own "Get Current Location" action to the automation, where you paid is passed
to Kopiyka by the Shortcuts app and stored in your own database like any other entry — Kopiyka does
not ask for a location itself while the automation runs, and the step is optional.

If you do not set this automation up, none of it happens.

## Apple Watch

If you use the watch app, your accounts and their balances, categories, tags, budgets, and your
recent and pending entries travel from your iPhone to your Apple Watch, and entries you log on the
watch (with where you logged them, if location is on) travel back. This happens over Apple's
WatchConnectivity between your paired iPhone and Apple Watch. That data does not pass through the
developer, and the app does not store it anywhere else.

## Widgets, notifications and the lock screen

Widgets and notifications can show amounts, balances, budgets and shop names. If you put a widget on
your lock screen, or allow notification previews there, anyone who can see your phone can read them
without unlocking it. You decide what goes there: remove the widget, or set notification previews
to "When Unlocked" in Settings → Notifications.

## Keeping your data safe

Kopiyka has no passcode of its own. Your data is protected by your phone's passcode and by the
encryption iOS applies to every app's files, so anyone who can unlock your phone can open Kopiyka.
Keep a passcode on your device.

- **The app's Documents folder** — receipt photos, and backups when iCloud Drive is off — is visible
  in the Files app under On My iPhone → Kopiyka, and to a computer you connect your phone to and
  trust, so that you can copy your own files off.
- **iCloud Drive backups** are stored and encrypted by Apple. Unless you turn on Advanced Data
  Protection for your Apple Account, Apple holds the keys to iCloud Drive; with it on, only your
  trusted devices do. See Apple's iCloud security overview for the details.
- **Exports are plain files.** A JSON backup, a CSV file or a ZIP bundle contains everything it
  says, including places and receipt photos, and is not encrypted or password-protected. Once you
  share or save one somewhere — email, a messaging app, a cloud drive, an AI assistant — it is
  handled by that service under its own terms, outside the app and outside the developer's reach.
  The guide to reorganising your categories with an AI tool works this way: what you upload is
  between you and that tool, so remove what you would rather not share before you do.

## Friends you add

The names of friends you split bills with, and what each owes, are your own notes, like a paper
ledger. They stay in your database and are not sent to the developer or to the friend. If you
share a split, an entry or a statement of who owes whom from the app (as text, a picture or a PDF
naming each person, what they owe, what they have paid back and the products from the receipt),
the file is made on your phone and you choose who receives it and how.

## Backups, export, and deleting everything

- **Backups** are written to your own iCloud Drive folder, described above. They are yours: open
  them in Files, move them, or delete them, and turn them off in Settings → Data management.
- **Export.** At any time you can export everything from Settings → Data management, as a JSON
  backup, a CSV file, or a ZIP bundle that includes your receipt photos.
- **Deleting your data.** Settings → Reset all data erases every account, category, tag, budget,
  transaction and friend from the phone. Receipt photo files, the stored exchange rates and some
  preferences (such as a home location) stay until you delete the app. **Deleting the app removes
  all of it**: the database, the photos, and backups kept on the device. Backups already written to
  iCloud Drive are separate — delete the **Kopiyka** folder in the Files app to remove those too. A
  copy inside a device backup made by iOS lasts until that backup is deleted or replaced.

## Your rights over what you keep in the app

Because the developer receives no data from the app, **there is nothing from the app held on the
developer's side to access, correct, or delete.** You control that data directly, on your own
device and in your own iCloud account, using the controls above.

## If you contact the developer

If you email the developer, open an issue on GitHub, or leave a tip through Buy Me a Coffee, the
developer receives what you send or what that service shows: your email address or GitHub
username, your name if you give it, your message, and any attachment.

- **Controller.** Oleksandr Kytsiuk-Horbunov, <kopiyka_budget@icloud.com>.
- **Purpose and legal basis.** To answer you, fix what you reported, and acknowledge your support:
  under Article 6(1)(b) GDPR where it concerns the app you use, and otherwise Article 6(1)(f), the
  developer's legitimate interest in supporting and improving the app. It is not used for marketing
  and not sold or shared.
- **Retention.** Emails are kept for 12 months after the last message, and longer only while needed
  to establish or defend a legal claim. GitHub issues stay public until you or the developer delete
  them.
- **Recipients.** Emails are stored with Apple (iCloud Mail), which acts for the developer. GitHub
  and Buy Me a Coffee handle what you give them under their own policies.
- **Outside the EU.** Apple, GitHub and Buy Me a Coffee may process data in the United States.
  Apple and GitHub take part in the EU–US Data Privacy Framework; for Buy Me a Coffee, see its own
  privacy policy for the safeguards it uses.
- **Your rights.** You can ask to see, correct, delete, restrict or receive a copy of your data.
  **You may object at any time to processing based on legitimate interest.** Write to the address
  above.
- **Complaints.** You can complain to the President of the Personal Data Protection Office (UODO),
  ul. Stawki 2, 00-193 Warszawa, Poland, or to the data protection authority where you live.

**GitHub issues are public.** Anyone can read them. Do not post a screenshot, an export or a
notification text with real figures, names or account numbers in an issue — email it instead, with
what you would rather not share removed.

## This website

This website is a set of static pages hosted on GitHub Pages. It has no analytics, no cookies, no
advertising, no forms and no external scripts or fonts. GitHub, as the host, records technical
information such as visitors' IP addresses to deliver the pages and keep the service secure, under
the GitHub Privacy Statement; the developer does not receive those logs. Hosting the site on GitHub
Pages rests on the developer's legitimate interest in publishing it (Article 6(1)(f) GDPR); GitHub
may process these logs in the United States under the EU–US Data Privacy Framework.

The site remembers the colour theme you pick in your own browser's storage (`localStorage`), only
after you pick one. It does not leave your browser and is not sent anywhere; clear your browser's
site data to remove it.

Links to the App Store, GitHub and Buy Me a Coffee take you to those services, which have their own
privacy policies.

## Children

Kopiyka is not directed at children and collects no data from anyone, of any age.

## What this page is

This policy is a description of how the app handles data, given so that you can decide whether to
use it. It is not a contract, it does not create rights or obligations beyond those the law already
gives you, and it does not add to the [Terms of Use](terms-of-use.md), which govern your use of the
app.

## Changes to this policy

If this policy changes, the updated version will be published at this address with a new date at
the top. The app is open source, so any change to what it actually does is visible in the
repository's history as well.

Translations of this policy are provided for convenience. If a translation differs from this
English version, the English version applies, unless the translation is more favourable to you.

## Contact

Questions about this policy go to the developer, Oleksandr Kytsiuk-Horbunov:

- Email: <kopiyka_budget@icloud.com>
- Repository and issue tracker: <https://github.com/SashaGo3/kopiyka-budget>
