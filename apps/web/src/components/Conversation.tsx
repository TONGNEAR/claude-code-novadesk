import type { TicketEvent } from '../lib/api'
import { formatDateTime, initialsOf } from '../lib/format'

export const Conversation = ({ events }: { events: TicketEvent[] }) => (
  <section aria-label="ประวัติการสนทนา" className="grid gap-4">
    {events.map((event) => {
      if (event.kind === 'system') {
        return (
          <div key={event.id} className="pl-10 text-sm text-ink-2">
            {formatDateTime(event.createdAt)} {event.body}
          </div>
        )
      }
      const internal = event.kind === 'internal_note'
      return (
        <article key={event.id} className="grid grid-cols-[28px_1fr] gap-3">
          <span
            aria-hidden="true"
            className="inline-grid size-7 place-items-center rounded-full bg-avatar text-2xs font-semibold text-ink"
          >
            {initialsOf(event.author)}
          </span>
          <div
            className={`rounded-md border px-4 py-3 ${internal ? 'border-note-line bg-note' : 'border-line bg-surface'}`}
          >
            <div className="mb-1 flex justify-between gap-3 text-sm text-ink-2">
              <b className="font-semibold text-ink">
                {event.author}
                {internal && ' (บันทึกภายใน)'}
              </b>
              <span className="whitespace-nowrap">{formatDateTime(event.createdAt)}</span>
            </div>
            {event.body.split('\n').map((line, index) => (
              <p key={index} className="mb-2 max-w-prose last:mb-0">
                {line}
              </p>
            ))}
          </div>
        </article>
      )
    })}
  </section>
)
