'use client'
import { createPortal } from 'react-dom'
import type { Slips } from '@campus/contracts'
import { usePrint } from '../forms/usePrint'
import '../forms/finance.css'
import './slips.css'

// Two slips on a sheet of A4. The last part folds up over the passwords and the first part folds back,
// so only the name shows once the slip is closed.
export function SlipSheet({ slips: s, done }: { slips: Slips; done: () => void }) {
  usePrint(done)
  const day = new Date().toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  })
  return createPortal(
    <section className="receipt-sheet slip-sheet" aria-label="Printable sign-in slips">
      {s.slips.map((slip) => (
        <article className="slip" key={slip.id}>
          <header>
            <strong>{s.school}</strong>
            <h2>For the family of {slip.student}</h2>
            <p>
              {[slip.class, slip.roll && 'Roll no. ' + slip.roll, slip.admissionNo]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <small>Private. To be opened only by the family.</small>
          </header>
          <div className="slip-inside">
            <p>
              Sign in at <b>{s.address.replace(/^https?:\/\//, '')}</b>
            </p>
            <div className="slip-people">
              {slip.people.map((p) => (
                <dl key={p.role + p.login}>
                  <dt>
                    {p.role} · {p.name}
                  </dt>
                  <dd>
                    <span>Username</span>
                    <code>{p.login}</code>
                  </dd>
                  <dd>
                    <span>Password</span>
                    {p.password ? <code>{p.password}</code> : 'Use a one-time code'}
                  </dd>
                </dl>
              ))}
            </div>
            {slip.keep.length > 0 && (
              <p>
                {slip.keep.join(' and ')}: keep the sign-in you already have. It can be on another
                child’s slip.
              </p>
            )}
            <small>
              Type the password with its capital letters and dashes. It works at once and you do not
              have to change it. Printed on {day}. With two slips, use the newer one.
            </small>
          </div>
          <footer>
            <span>1. Fold this part up. 2. Fold the top part back. 3. Seal the edges.</span>
          </footer>
        </article>
      ))}
    </section>,
    document.body,
  )
}
