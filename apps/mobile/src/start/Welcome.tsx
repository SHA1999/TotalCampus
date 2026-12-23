import type { ReactNode } from 'react'
import mark from '@campus/workspace/layouts/campus-weave.svg'
import scene from '../screens/art/school.svg'

// The green page around the school code and the sign-in.
export function Welcome({
  title,
  sub,
  children,
}: {
  title: string
  sub: string
  children: ReactNode
}) {
  return (
    <div className="m-app">
      <main className="m-screen m-welcome" data-move="first">
        <header className="m-header">
          <img className="m-scene" src={scene.src} alt="" />
          <div className="m-shade" />
          <div className="m-top">
            <span className="m-logo">
              <img src={mark.src} alt="CampusWeave" />
            </span>
          </div>
          <div className="m-title">
            <h1>{title}</h1>
            <div className="m-sub">{sub}</div>
          </div>
        </header>
        <div className="m-cards">{children}</div>
      </main>
    </div>
  )
}
