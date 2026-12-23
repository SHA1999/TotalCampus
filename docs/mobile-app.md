# Phone app

One app serves every school. A family enters the code of their school once, signs in, and stays signed in. The app is for students and parents. Staff use the website.

| Person  | Menu                                   | Also                                                                                          |
| ------- | -------------------------------------- | --------------------------------------------------------------------------------------------- |
| Student | Home, Timetable, Lessons and Classwork | Quizzes, attendance, results, school bus, notices, alerts and profile                         |
| Parent  | Home, Attendance, Fees and Results     | Homework, lessons, timetable, school bus, messages, notices, alerts, leave and child switcher |

Only a student's own sign-in hands in work. Only a parent pays, asks for leave or writes messages. Staff and administrators have no phone app.

## Where it runs

`apps/mobile` is an [Expo](https://docs.expo.dev) project in React Native. One set of screens makes three things:

| Where                                                                                                   | How people sign in                                                                              |
| ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| The Android app                                                                                         | School code, then the phone's browser for the sign-in page                                      |
| The iPhone app. Not built or tested yet                                                                 | The same                                                                                        |
| The website, at `/m`. Plain files that the shell serves, and people can add the page to the home screen | The website's own sign-in. With Keycloak no code is asked, because the account names the school |

The app does not depend on the portal or any other product. It calls the API and shares code without screens, such as payments and quiz answers, through `packages/workspace`.

## From a code to a school

1. The app sends the code, and only the code, to the school directory: `GET /public/schools/MAPLE`. It gets the school's name and server. The directory holds no usernames, passwords or school records. See [schools](schools.md).
2. From then on the app talks to that school's server. Schools on the shared server all have the same one.
3. With Keycloak the app opens `/api/auth/app/login` in the phone's own browser, so it never sees the password. The sign-in page adds the school's ending to the username, so people type `asha`, not `asha@maple`.
4. The browser returns to `campusweave://signed-in` with a code that lasts two minutes, works once and needs a proof that only the app that started has (PKCE).
5. The app exchanges it for a token and keeps it in the phone's secure storage. The server keeps the Keycloak tokens, as it does for the website.

An account of another school is refused, also with the right password. A phone stays signed in for 30 days without use and 180 days at most. An administrator, or the person in **Security**, can end it earlier. Someone who loses access in Team access is out within five minutes.

## Try it

On a computer, in a browser at phone size:

```
pnpm dev:local
pnpm demo:learning
```

Open http://127.0.0.1:3000/m, enter `MAPLE` and sign in as `demostudent` or `demoparent`. The sample password is in [tools/learning-demo.mjs](../tools/learning-demo.mjs).

On an Android phone or an Android Studio virtual phone, install the test file. Every push builds it: open the **android** job in GitHub Actions and download `campusweave-test-app`. A test build starts with the server `http://127.0.0.1:3000` and shows **Test build: change the server** under the school code. Enter the https address of a test site there. For a server on your own computer, connect the phone by USB, run `adb reverse tcp:3000 tcp:3000` and leave the address as it is. Remove a test app from before version 0.2 first, because it was signed with another key.

### See a change at once with Expo Go

Start the demo as above. A saved file then shows on the phone within a second or two.

**Android, by USB.** Expo installs the right Expo Go when you press **a**:

```
adb reverse tcp:3000 tcp:3000
cd apps/mobile
pnpm start
```

**iPhone, or Android without a cable.** Install Expo Go from the store and join the same Wi-Fi as the computer. Then:

```
cd apps/mobile
pnpm start:wifi
```

Scan the code with the iPhone's camera, or inside Expo Go on Android. Expo passes the app's calls on to the demo, so anyone on that Wi-Fi can reach the demo's API while it runs. Use it on a network you trust and stop it when you finish. Pages of the full website do not open this way.

The sign-in through Keycloak needs an installed app, because Expo Go does not own the address that the browser returns to.

### Build it yourself

You need Android Studio, or a JDK 21 and the Android SDK. Expo makes the Android project from `app.config.ts`, so it is not in Git.

```
pnpm build
pnpm --filter @campus/mobile run android
cd apps/mobile/android && ./gradlew assembleRelease
```

With a phone or emulator connected, `pnpm test:android` installs the file and uses it like a family does.

| Setting at build time | Meaning                                                                             |
| --------------------- | ----------------------------------------------------------------------------------- |
| `TC_APP_SERVER`       | The address that holds the school directory. A store build must name the public one |
| `TC_APP_RELEASE=1`    | Leaves out the server field and allows only https                                   |

`TC_APP_MINIMUM_VERSION` on the API asks older apps to update. The version comes from `apps/mobile/package.json`.

## Behaviour

Back goes one screen back and ends at Home. A menu item replaces what was open above Home. On the website each screen has an address, such as `/m?view=fees`. Pulling a page down loads it again in the app. Screens keep what they loaded in memory for one sign-in and refresh it in the background. School records are not stored on the device, and there is no offline mode. The phone keeps the school and the sign-in. Pictures, videos and sound play in the page. Other files, the printed report card and the full website open in the phone's browser. A school with the live Razorpay gateway cannot take payments inside the app yet, and the app says to pay on the website.

### Look and motion

- Green (`#0f6b4d` to `#0a4532`) is the only main colour. Icons use the same greens with one gold accent. The profile button shows the first letter of the name.
- The motion rules follow Emil Kowalski's public [design engineering skill](https://github.com/emilkowalski/skills): custom ease-out curves, under 300 ms for controls, a small press on every button, and sheets that follow the finger and close on a flick.
- The logo and the profile button stay at the top. As a page scrolls they move into a slim green bar, and its title appears between them.
- After signing in or opening the app, a green screen with the school bus and a short phrase covers the app until Home is ready. The phrases are in `apps/mobile/src/start/Opening.tsx`.
- Home shows a banner for each notice of the kind **Event** that is still to come, for the child's class or for everyone. Its drawing follows from the words in the title: sport, learning or a celebration. Without events there is no banner. Staff publish events on the **Notices** screen.
- The app follows Apple's [Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines/) on these points: everything that can be pressed is at least 44 points high, except days in a calendar. Text grows with the phone's text size, up to 1.7 times. Text has a contrast of 4.5 to 1. Every sheet has a close button next to the pull-down, and asks before it throws away something written. The menu item of the open screen scrolls it to the top. The phone gives a short tap when something is done, fails or a choice changes. With **Reduce Motion** on, sheets and the opening screen fade instead of moving.
- The menu floats 16 points above the bottom, as in the design. On an iPhone with a line at the bottom it is 22, and on Android it stays clear of the system buttons.
- Menu tabs only fade, because people use them all day.
- Screens arrive and leave the way the phone's own apps do.

## Code

| Path                             | Holds                                                                                                                                                                      |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/start`                      | School code, sign-in, what the phone keeps, and the server in use                                                                                                          |
| `src/screens`                    | The screens. `basics.tsx` has text, buttons and fields, `ui.tsx` cards and lists, `Sheet.tsx` the sheet, `route.ts` the way between screens and `store.ts` the loaded data |
| `src/theme.ts`                   | Colours, fonts and shadows                                                                                                                                                 |
| `app.config.ts`                  | Name, icon, permissions and build settings                                                                                                                                 |
| `apps/api/src/app.controller.ts` | The directory and app sign-in                                                                                                                                              |

## Not done yet

- Push notifications, UPI apps inside the payment page and a message while the phone is offline.
- The iPhone app and both store listings. A store build also needs a permanent web address and a signing key.
- Teacher and employee screens.
- The library. Phones can open it in the LMS pages.
