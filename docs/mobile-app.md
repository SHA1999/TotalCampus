# Phone app

One app serves every school. A family enters the code of their school once, signs in, and stays signed in. The app is for students and parents. Bus drivers run their trips in it, and teachers and the office follow the school buses. For everything else staff use the website.

| Person  | Menu                                   | Also                                                                                          |
| ------- | -------------------------------------- | --------------------------------------------------------------------------------------------- |
| Student | Home, Timetable, Lessons and Classwork | Quizzes, attendance, results, school bus, notices, alerts and profile                         |
| Parent  | Home, Attendance, Fees and Results     | Homework, lessons, timetable, school bus, messages, notices, alerts, leave and child switcher |

A student hands in work. A parent can do it for a child up to the class the school set, except for a quiz. Only a parent pays, asks for leave or writes messages. Staff who can see students or fees get one list, **School buses**. A driver gets their own route and one button to start it.

## Several children

The names of the children are in the green header. **All** shows every child, and Home, Fees, Messages, Notices, Alerts and School bus then cover the whole family. Attendance, Results, Homework, Lessons and Timetable are about one child, and a tap on a name switches the page to the other. The phone keeps the last choice. A parent of one child sees no names and no **All**.

- Fees ticks the open bills of all children and pays them at once. Each bill keeps its own receipt.
- A leave request can name several children. It is saved for all of them or for none.
- Children at one stop of one bus share a page. Otherwise School bus lists the buses first.
- An alert about one child opens that child's page. A family page stays as it was.

## Where it runs

`apps/mobile` is an [Expo](https://docs.expo.dev) project in React Native. One set of screens makes three things:

| Where                                                                                                   | How people sign in                                                                              |
| ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| The Android app                                                                                         | School code, then the phone's browser for the sign-in page                                      |
| The iPhone app. Not built or tested yet                                                                 | The same                                                                                        |
| The website, at `/m`. Plain files that the shell serves, and people can add the page to the home screen | The website's own sign-in. With Keycloak no code is asked, because the account names the school |

The app does not depend on the portal or any other product. It calls the API and shares code without screens, such as payments and quiz answers, through `packages/workspace`.

## The live bus

A driver presses **Start morning trip** or **Start afternoon trip**. From then until **Finish trip**, the phone sends the place of the bus every five seconds. The family of each student on that route sees it on a map, with the minutes and the stops before their own, and Home says how far away it is. Without a trip there is no map, only when the next bus starts. The office sets the driver, the stops and the school's place, see [services](services.md#the-live-bus).

- **The estimate is simple on purpose.** It takes the way along the roads from the bus through each stop ahead and assumes 20 km an hour. It knows nothing about traffic.
- **Far from the route.** While the bus is more than 50 km from every stop and the school, there is no time and the map shows only the route. The driver reads "You are far from the pickup point" and families read "Bus far away". The app never asks a parent for their own location, so it does not matter where they are.
- A stop counts as reached when the bus comes within 120 metres. The driver can also tap **Reached**, or go back one stop.
- An older place says so: after a minute and a half without news the map shows "Last seen 2 minutes ago".
- Families see only the bus their child has a place on, and never how many or which children ride it.
- **Location permission** is asked from drivers only, and only "while using the app". The installed app keeps sharing with the screen off: Android shows a notice for the whole trip, and iPhones show the blue location mark. In Expo Go and in a browser the app must stay open on the screen.
- **The first trip follows a suggested way, the next ones follow the driver.** While a trip runs, the server keeps its path. When it ends, the worker makes that path the way of the route, for morning and afternoon apart, and deletes it. What stays is a line without the driver's name or the time. The last trip counts, so a single detour shows on the next trip and is gone after the one that follows. Between two stops the old way stays when the bus missed one of them or the phone was silent for more than 500 metres. Moving a stop or the school starts again with the suggested way.
- **The suggested way** comes from the [OpenStreetMap routing server](https://routing.openstreetmap.de/about.html), which is free, needs no key and gives no guarantee. The worker asks it once when the office saves a route or moves the school, at most one request a second, and keeps the answer. It sends only the places, never a name. The server knows cars, not buses, so a road can be too narrow. Until the way is known, and where no road leads to a stop, the map draws straight lines and the estimate makes them 30% longer. When the bus takes another road, a dotted line leads straight to its next stop. `TC_ROUTE_SERVER` on the worker names another [OSRM](https://project-osrm.org) server, and `none` turns this off. For many schools, run your own.
- **The map** is [MapLibre](https://maplibre.org) with pictures from [OpenFreeMap](https://openfreemap.org), which needs no key, account or payment and gives no guarantee. Without it the bus, stops and minutes still show on a plain ground. `TC_MAP_STYLE` on the API names another MapLibre style, such as one from your own server. `plain` uses no map service at all.

To try it on one computer, open `/m` in two browsers: `demodriver` in one, which asks for the location, and `demoparent` in the other. The demo route is in Hyderabad, so elsewhere the app says that the bus is far away until you move the stops near you.

## From a code to a school

1. The app sends the code, and only the code, to the school directory: `GET /public/schools/MAPLE`. It gets the school's name and server. The directory holds no usernames, passwords or school records. See [schools](schools.md).
2. From then on the app talks to that school's server. Schools on the shared server all have the same one.
3. With Keycloak the app opens `/api/auth/app/login` in the phone's own browser, so it never sees the password. The sign-in page adds the school's ending to the username, so people type `asha`, not `asha@maple`. **Sign in as a student or parent** on that page takes a mobile number, an email or a one-time code.
4. The browser returns to `campusweave://signed-in` with a code that lasts two minutes, works once and needs a proof that only the app that started has (PKCE).
5. The app exchanges it for a token and keeps it in the phone's secure storage. The server keeps the Keycloak tokens, as it does for the website.

An account of another school is refused, also with the right password. A phone stays signed in for 30 days without use and 180 days at most. An administrator, or the person in **Security**, can end it earlier. Someone who loses access in Team access is out within five minutes.

### Several schools, and work at one of them

- **Profile → My schools** adds another school by its code. Each school keeps a sign-in of its own in the phone's secure storage, and one school is open at a time. Nothing is mixed on one page, because each school has its own records and can have its own server. A sign-in is only ever sent to the server it came from.
- The directory still gets the code of a school and nothing else.
- Signing out takes one school off the phone and opens the next one that is signed in. An alert names its school, and a tap opens that school first.
- A school's alerts come once the person has opened it in the app and allowed them.
- Someone who works at the school and has children there sees **My children** and **My work** at the top. The phone remembers the side for each school. A driver starts with the bus, everyone else with their children. A trip goes on while the driver looks at the other side or at another school.
- In a browser with Keycloak there is one sign-in for the whole website, so **My schools** is not shown there.

## Try it

On a computer, in a browser at phone size:

```
pnpm dev:local
pnpm demo:learning
```

Open http://127.0.0.1:3000/m, enter `MAPLE` and sign in as `demostudent`, `demoparent`, `demoteacher` or `demodriver`. The sample password is in [tools/learning-demo.mjs](../tools/learning-demo.mjs).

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

Scan the code with the iPhone's camera, or inside Expo Go on Android. The map comes from Expo itself, so a change to it also shows at once. Expo passes the app's calls on to the demo, so anyone on that Wi-Fi can reach the demo's API while it runs. Use it on a network you trust and stop it when you finish. Pages of the full website do not open this way.

### Use the deployed server in Expo Go

This needs no demo on the computer. Put the server's https address, without a path, in `.local/live-server.txt` once, or in `TC_APP_SERVER`. Join the same Wi-Fi with the phone, then:

```
cd apps/mobile
pnpm start:live
```

Scan the code as above. Expo sends the screens from this computer, and the phone calls the deployed server itself over https. The app looks like a store build: no server field and no demo sign-in. What you change is saved in the school's real records.

- **Parents and students** tap **Sign in as a student or parent** on the sign-in page. Its first form is for staff.
- **iPhone.** Signing in opens the phone's own sign-in window, as in the installed app.
- **Android.** Expo Go does not own the address that the browser returns to, so the app shows the sign-in page over itself. Only Expo Go does this. An installed app always uses the phone's browser and never sees the password.
- Alerts while the app is closed, and a bus trip with the screen off, need an installed app.

### Build it yourself

You need Android Studio, or a JDK 21 and the Android SDK. Expo makes the Android project from `app.config.ts`, so it is not in Git.

```
pnpm build
pnpm --filter @campus/mobile run android
cd apps/mobile/android && ./gradlew assembleRelease
```

With a phone or emulator connected, `pnpm test:android` installs the file and uses it like a family does. `pnpm test:expo-go` needs Docker too. It opens the app in Expo Go, signs a parent of two children in through Keycloak and pays for both with the Sandbox.

| Setting at build time   | Meaning                                                                                   |
| ----------------------- | ----------------------------------------------------------------------------------------- |
| `TC_APP_SERVER`         | The address that holds the school directory. A store build must name the public one       |
| `TC_APP_RELEASE=1`      | Leaves out the server field and allows only https                                         |
| `TC_APP_GOOGLE_FILE`    | The full path of `google-services.json` from Firebase. Turns on alerts in the Android app |
| `TC_APP_APPLE_ALERTS=1` | Turns on alerts in the iPhone app. Needs a paid Apple Developer account                   |

`TC_APP_MINIMUM_VERSION` on the API asks older apps to update. The version comes from `apps/mobile/package.json`.

## Alerts on the phone

A parent gets school news while the app is closed: the bus is near, the bus reached school, absences, leave, fees, payments, results, notices and messages. [Notifications](notifications.md#alerts-on-phones) has the rules and the words.

- The app never asks for permission when it opens. A card on **Alerts** and on the bus page offers **Turn on alerts**. After a refusal the card opens the phone's settings.
- Android has two kinds of alert, **School bus** and **News from school**, so a person can silence one of them.
- A tap opens the child, notice, conversation or bus the alert is about. "Reached school" takes the place of "10 minutes away".
- Signing out stops the alerts on that phone. So do a changed password and an administrator who ends the sign-in.
- Expo Go and the website do not get them, and the card does not show there.

To turn them on for real phones:

1. Make a Firebase project with an Android app named `app.campusweave.family`. Download `google-services.json` for the build, and a private key of a service account for the server.
2. For iPhones, make an APNs key (`.p8`) in a paid Apple Developer account. Note its key ID and the team ID.
3. Set these on the API and the worker, and keep the files out of Git. They work only with `TC_STAFF_ONLY=1` and `TC_LIVE=1`.

| Setting                                       | Meaning                                                                                         |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `TC_FCM_FILE`                                 | The path of the private key from Firebase                                                       |
| `TC_APNS_FILE`, `TC_APNS_KEY`, `TC_APNS_TEAM` | The path of the `.p8` file, its key ID and the team ID                                          |
| `TC_APNS_TEST=1`                              | Uses Apple's test server, for an iPhone app that was not installed from the store or TestFlight |

## Behaviour

An alert opens the screen it is about, such as Fees or Attendance. An alert about a notice shows that notice in full. Back goes one screen back and ends at Home. A menu item replaces what was open above Home. On the website each screen has an address, such as `/m?view=fees`. Pulling a page down loads it again in the app. Screens keep what they loaded in memory for one sign-in and refresh it in the background. School records are not stored on the device, and there is no offline mode. The phone keeps the school and the sign-in. Pictures, videos and sound play in the page. Other files, the printed report card and the full website open in the phone's browser. Fees are paid in the window of Razorpay or Cashfree, which opens over the app. A UPI choice opens the UPI app on the phone. If a bank's page ends without an answer, the family closes the window, and the bill changes once the provider has told the school's server, so the [webhook](online-fees.md#setting-up-a-provider) must be set up.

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
| `src/start`                      | School code, sign-in, the schools on the phone, and the server in use                                                                                                      |
| `src/screens`                    | The screens. `basics.tsx` has text, buttons and fields, `ui.tsx` cards and lists, `Sheet.tsx` the sheet, `route.ts` the way between screens and `store.ts` the loaded data |
| `src/screens/bus`                | The map, the live bus and its words. The map itself is one page, `public/map`, which the app shows in a web view and the website in a frame                                |
| `src/alerts`                     | Alerts on the phone: permission, the phone's address and what a tap opens. The website has a version that does nothing                                                     |
| `src/web`                        | Web pages over the app: the payment window, and signing in with Expo Go on Android                                                                                         |
| `src/work`                       | The driver's trip, sharing the location, and the list of buses for staff                                                                                                   |
| `src/theme.ts`                   | Colours, fonts and shadows                                                                                                                                                 |
| `app.config.ts`                  | Name, icon, permissions and build settings                                                                                                                                 |
| `apps/api/src/app.controller.ts` | The directory and app sign-in                                                                                                                                              |

## Not done yet

- A real payment on a phone. The payment window is tested with a stand-in for the providers, and no UPI app has been opened from it yet. Razorpay's own page opens in a desktop browser, but the Android emulator shut down twice while loading it, so try it on a real phone first.
- A message while the phone is offline.
- The iPhone app and both store listings. A store build also needs a permanent web address and a signing key.
- Alerts on a real phone. The server's part is tested against stand-ins for Google and Apple, and the Android project is made with the alerts in it, but no alert has reached a phone yet.
- The moving bus on the lock screen.
- Google Play asks for a declaration about location in the foreground service before the app is listed.
- Teacher and employee screens, apart from the school buses.
- The library. Phones can open it in the LMS pages.
