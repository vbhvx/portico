import { EndCta } from '@/components/marketing/chrome'
import { ContactForm } from './contact-form'

export const metadata = { title: 'Contact', description: 'Send a message to the Portico team.' }

export default function Contact() {
  return (
    <>
      <section className="mx-auto grid max-w-5xl gap-10 px-4 py-14 sm:px-6 lg:grid-cols-[1fr_1.1fr]">
        <div>
          <h1 className="text-4xl font-semibold tracking-tight">Write to us.</h1>
          <p className="mt-4 text-ink-2">Questions about plans, limits or how a request was decided are welcome. This form opens your email app with the message filled in; nothing is stored by Portico.</p>
          <p className="mt-4 text-sm text-ink-2">If you already have an account, Help and support in the console keeps your messages in one thread.</p>
        </div>
        <ContactForm />
      </section>
      <EndCta />
    </>
  )
}
