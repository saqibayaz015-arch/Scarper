import Link from 'next/link';

const features = [
  { title: 'Website contact extraction', description: 'Find publicly available emails, phone numbers and contact details from websites.' },
  { title: 'Social profile discovery', description: 'Collect public social media profile links connected to a website.' },
  { title: 'Batch website processing', description: 'Process multiple website URLs and review organized results in one workspace.' },
];

export default function HomePage() {
  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <Link href="/" className="text-xl font-bold tracking-tight text-blue-700">LinkScope</Link>
        <nav className="flex items-center gap-3">
          <Link href="/auth/sign-in" className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">Sign in</Link>
          <Link href="/auth/sign-up" className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800">Create account</Link>
        </nav>
      </header>

      <section className="mx-auto max-w-6xl px-5 pb-16 pt-16 text-center sm:px-8 sm:pt-24">
        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-blue-700">Website research, made simpler</p>
        <h1 className="mx-auto mt-5 max-w-3xl text-4xl font-bold tracking-tight sm:text-6xl">Turn websites into useful business contacts.</h1>
        <p className="mx-auto mt-6 max-w-2xl text-lg leading-8 text-slate-600">LinkScope helps you discover publicly listed contact information and social profiles from websites, then review your results in one private workspace.</p>
        <div className="mt-9 flex flex-col justify-center gap-3 sm:flex-row">
          <Link href="/auth/sign-up" className="rounded-xl bg-blue-700 px-7 py-3.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-800">Get started</Link>
          <Link href="/auth/sign-in" className="rounded-xl border border-slate-300 bg-white px-7 py-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-100">Sign in to workspace</Link>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-4 px-5 pb-20 sm:grid-cols-3 sm:px-8">
        {features.map((feature) => (
          <article key={feature.title} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="mb-4 h-2 w-10 rounded-full bg-blue-600" />
            <h2 className="text-lg font-bold">{feature.title}</h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">{feature.description}</p>
          </article>
        ))}
      </section>

      <footer className="border-t border-slate-200 px-5 py-7 text-center text-sm text-slate-500">LinkScope · Website &amp; Social Contact Scraper</footer>
    </main>
  );
}
