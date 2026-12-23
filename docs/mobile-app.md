# Phone app

One app serves every school. A family enters the code of their school once, signs in, and stays signed in. The app is for students and parents. Staff use the website.

| Person  | Menu                                   | Also                                                                                          |
| ------- | -------------------------------------- | --------------------------------------------------------------------------------------------- |
| Student | Home, Timetable, Lessons and Classwork | Quizzes, attendance, results, school bus, notices, alerts and profile                         |
| Parent  | Home, Attendance, Fees and Results     | Homework, lessons, timetable, school bus, messages, notices, alerts, leave and child switcher |

Only a student's own sign-in hands in work. Only a parent pays, asks for leave or writes messages. Staff and administrators have no phone app.

## Where it runs

`apps/mobile` holds the screens. They are built twice from the same source.

| Build | Where | How people sign in |
| --- | --- | --- |
| `dist` | The website, at `/m`. The shell serves the files, and people can add the page to the home screen | The website's own sign-in. With Keycloak no code is asked, because the account names the school |
| `dist-app` | Inside the Android app, in `apps/mobile/android` | School code, then the phone's browser for the sign-in page |

The app does not depend on the portal or any other product. It calls the API and shares code through `packages/workspace`.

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

Open http://127.0.0.1:3000/m, enter `MAPLE` and sign in as `demostudent` or `demoparent`. The sample password is in [tools/learning-demo.mjs](../tools/learning-demo.mjs). After a change in `apps/mobile`, reload the page.

On an Android phone, install the test file. Every push builds it: open the **android** job in GitHub Actions and download `campusweave-test-app`. A test build starts with the server `http://127.0.0.1:3000` and shows **Test build: change the server** under the school code. Enter the https address of a test site there. For a server on your own computer, connect the phone by USB, run `adb reverse tcp:3000 tcp:3000` and leave the address as it is.

To build it yourself you need Android Studio, or a JDK 21 and the Android SDK:

```
pnpm --filter @campus/mobile... build
pnpm --filter @campus/mobile run android
cd apps/mobile/android && ./gradlew assembleDebug
```

| Setting at build time | Meaning |
| --- | --- |
| `TC_APP_SERVER` | The address that holds the school directory. A store build must name the public one |
| `TC_APP_RELEASE=1` | Leaves out the server field |

`TC_APP_MINIMUM_VERSION` on the API asks older apps to update. The version comes from `apps/mobile/package.json`.

## Behaviour

Each screen has an address, such as `/m?view=fees`, so the phone's back button works. Screens keep what they loaded in memory for one sign-in and refresh it in the background. School records are not stored on the device, and there is no offline mode. The phone keeps the school and the sign-in. Files, the report card print view and the full website open in the phone's browser.

### Look and motion

- Green (`#0f6b4d` to `#0a4532`) is the only main colour. Icons use the same greens with one gold accent. The profile button shows the first letter of the name.
- The motion rules follow Emil Kowalski's public [design engineering skill](https://github.com/emilkowalski/skills): custom ease-out curves, under 300 ms for controls, a small press on every button, and sheets that follow the finger and close on a flick.
- Menu tabs only fade, because people use them all day. A deeper screen slides in, and back slides the other way.
- With reduced motion set on the phone, fades stay and movement stops.

## Code

| Path | Holds |
| --- | --- |
| `src/start` | School code, sign-in, what the phone keeps, and the server in use |
| `src/screens` | The screens. `mobile.css` has the colours and curves, `route.ts` the addresses, `store.ts` the loaded data and `ui.tsx` the shared parts, such as `Sheet` |
| `android` | The Android project. `cap sync` copies the screens into it |
| `apps/api/src/app.controller.ts`, `appAccess.ts` | The directory, app sign-in and the two addresses that may call the API from an app |

## Not done yet

- Push notifications, UPI apps inside the payment page and a message while the phone is offline.
- The iPhone app and both store listings. A store build also needs a permanent web address and a signing key.
- Teacher and employee screens.
- The library. Phones can open it in the LMS pages.
