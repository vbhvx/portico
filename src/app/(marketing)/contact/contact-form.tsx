'use client'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input, Select, Textarea } from '@/components/ui/form'

const TO = 'hello@portico.example'

/** A mailto link, not a stored message: the page has no backend for it. */
export function ContactForm() {
  const [href, setHref] = useState<string | null>(null)
  return (
    <form
      className="space-y-4 rounded-xl border border-line bg-surface p-6"
      onSubmit={(e) => {
        e.preventDefault()
        const fd = new FormData(e.currentTarget)
        const subject = `[${fd.get('topic')}] message from ${fd.get('name')}`
        const body = `${fd.get('message')}\n\n${fd.get('name')} <${fd.get('email')}>`
        const link = `mailto:${TO}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
        setHref(link)
        window.location.href = link
      }}
    >
      <Input label="Your name" name="name" required autoComplete="name" />
      <Input label="Your email" name="email" type="email" required autoComplete="email" />
      <Select label="Topic" name="topic" options={[{ value: 'Question', label: 'A question' }, { value: 'Pricing', label: 'Pricing' }, { value: 'Security', label: 'Security' }, { value: 'Other', label: 'Something else' }]} />
      <Textarea label="Message" name="message" required rows={5} />
      <Button type="submit">Open email draft</Button>
      {href && <p role="status" className="text-sm text-ink-2">If nothing opened, write to <a className="underline" href={href}>{TO}</a>.</p>}
    </form>
  )
}
