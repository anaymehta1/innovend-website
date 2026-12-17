// Public home page (what everyone sees before logging in).
import React, { useState } from 'react';
import {
  ArrowRight, Check, ChevronDown, ClipboardList, Coffee, CreditCard, CupSoda, Dumbbell, Building2, Hotel,
  Mail, MapPin, Package, Phone, ShieldCheck, Sparkles, Sun, Truck, Waves, Wrench, Zap, Cookie, Users,
  Scissors, GraduationCap, WashingMachine, Home as HomeIcon, Clock, CalendarCheck, Settings2,
} from 'lucide-react';
import RotatingWord from '../components/RotatingWord';
import { Logo } from '../components/Brand';

const CONTACT_EMAIL = 'hello@innovend.net';

const INCLUDED = [
  { icon: Zap, text: 'Machine and installation at no cost' },
  { icon: Truck, text: 'Restocking on a schedule that fits you' },
  { icon: Wrench, text: 'Cleaning, repairs and refunds handled' },
  { icon: CreditCard, text: 'Cash, card and mobile pay accepted' },
  { icon: Settings2, text: 'A product mix you help choose' },
];

const BENEFITS = [
  { icon: ShieldCheck, title: 'Completely Free', text: 'No upfront costs, no monthly fees and no hidden charges. You provide the space, power and WiFi. We cover everything else.' },
  { icon: Users, title: 'A Better Experience', text: 'Give customers, members and staff quick access to snacks and drinks. A well placed machine makes a waiting area or break room more welcoming.' },
  { icon: Wrench, title: 'Hands Off Maintenance', text: 'We restock, clean and repair. Modern touchscreens and UV sanitization keep every machine looking sharp and professional.' },
  { icon: Settings2, title: 'Your Selection', text: 'You have a say in what goes in the machine. We stock what your people actually buy, including healthier options.' },
  { icon: MapPin, title: 'Local and Responsive', text: 'We are a local Montgomery County business. Reach us any time and we respond within 3 business days, with urgent issues first.' },
  { icon: Sparkles, title: 'Love It, or We Pick It Up', text: 'Try it at your location. If it is not a good fit, we come and take the machine back.' },
];

const STEPS = [
  { icon: ClipboardList, title: 'Tell us about your location', text: 'Fill out the short request form. It takes about two minutes.' },
  { icon: Phone, title: 'We get in touch', text: 'We review your request and contact you within 3 business days to talk through placement.' },
  { icon: CalendarCheck, title: 'Quick site visit', text: 'We visit to pick the best spot and the right machine for your space and traffic.' },
  { icon: Truck, title: 'We install and take care of it', text: 'We deliver, stock and maintain the machine. You enjoy the convenience.' },
];

const SERVE = [
  { icon: Building2, label: 'Offices' },
  { icon: Dumbbell, label: 'Gyms' },
  { icon: Waves, label: 'Pools' },
  { icon: Scissors, label: 'Salons' },
  { icon: Hotel, label: 'Hotels' },
  { icon: HomeIcon, label: 'Apartments and HOAs' },
  { icon: WashingMachine, label: 'Laundromats' },
  { icon: GraduationCap, label: 'Schools' },
];

const MACHINES = [
  { icon: Cookie, name: 'Snack Machines', text: 'MarketOne 6 Wide with 48 selections and room for up to 738 items.', specs: ['10.1" touchscreen', 'iVend guaranteed delivery', 'UVend sanitization', '48 product selections'] },
  { icon: CupSoda, name: 'Drink Machines', text: 'Cold drink elevator machine with 36 selections and 216 items.', specs: ['7" touchscreen', 'Pre-cool storage area', 'UVend sanitization', '36 product selections'] },
  { icon: Package, name: 'Combo Machines', text: 'MarketOne 5 Wide Combo with snacks and drinks in one cabinet.', specs: ['7" touchscreen', 'Snacks and drinks', 'Anti-fog heated glass', '38 product selections'] },
  { icon: Coffee, name: 'Coffee Machines', text: 'Fresh brew coffee machine with 34 drink options.', specs: ['Fresh brew technology', 'Coffee, cappuccino and espresso', 'Hot chocolate and tea', 'UVend sanitization'] },
  { icon: Sun, name: 'Outdoor Machines', text: 'Weather ready machines for pools, sports fields and outdoor common areas.', specs: ['Weather ready cabinet', 'Cash, card and mobile pay', 'Snacks, drinks or combo', 'Built for pools and fields'] },
  { icon: Dumbbell, name: 'Specialty Machines', text: 'For fitness centers, laundromats, car washes and other unique spaces.', specs: ['Fitness and wellness products', 'Laundry supplies', 'School supplies', 'PPE options'] },
];

const PRODUCTS = [
  { group: 'Sodas and Soft Drinks', items: ['Coca-Cola and Diet Coke', 'Pepsi and Diet Pepsi', 'Dr Pepper', 'Mountain Dew', 'Sprite and Fanta', '7UP and Root Beer'] },
  { group: 'Energy and Sports', items: ['Monster Energy', 'Bang Energy', 'Gatorade', 'Powerade', 'Prime'] },
  { group: 'Water, Coffee and Tea', items: ['Water and Smartwater', 'Starbucks Frappuccino', 'Arizona Tea', 'Gold Peak Tea'] },
  { group: 'Chips and Savory', items: ['Doritos', 'Ruffles', 'Takis', 'Sun Chips', 'Pretzels', 'Goldfish', 'SkinnyPop'] },
  { group: 'Candy and Sweets', items: ['Snickers and Twix', "M&M's and Skittles", "Reese's", 'KitKat', 'Starburst', 'Sour Patch Kids'] },
  { group: 'Healthier Picks', items: ['Nature Valley Bars', 'KIND Bars', 'Rice Krispies Treats'] },
];

const FAQS = [
  { q: 'Is it really free?', a: 'Yes. There is no cost to install, stock or maintain the machine, and no monthly fee. You provide the space, a standard power outlet and WiFi.' },
  { q: 'How does InnoVend make money?', a: 'We buy products wholesale and sell them through the machine. Sales cover our costs, so there is nothing to bill you.' },
  { q: 'What areas do you serve?', a: 'Montgomery County, Maryland, including Rockville, Gaithersburg, Bethesda, Germantown, Potomac and North Potomac.' },
  { q: 'What kinds of places is this a good fit for?', a: 'Anywhere people wait, work out, work or gather: offices, gyms, pools, salons, hotels, apartment buildings, HOA clubhouses, laundromats, schools, medical offices and car washes.' },
  { q: 'Can I choose what goes in the machine?', a: 'Yes. We set the mix with you based on your space and your people, and we keep adjusting it based on what your community enjoys.' },
  { q: 'Who handles restocking, cleaning and repairs?', a: 'We do, all of it. If a machine has a problem, report it and we respond within 3 business days, with machine down issues handled first.' },
  { q: 'What payment methods do the machines take?', a: 'Cash and coins, credit and debit cards, and contactless mobile payments like Apple Pay and Google Pay.' },
  { q: 'What happens if it is not a good fit?', a: 'Love it, or we pick it up. Let us know and we will schedule a time to remove the machine.' },
  { q: 'How do I get started?', a: 'Tap Request a Machine and fill out the short form. We review every request and reach out within 3 business days.' },
];

function SectionHeading({ eyebrow, title, text, center = true }) {
  return (
    <div className={center ? 'mx-auto max-w-2xl text-center' : 'max-w-2xl'}>
      {eyebrow && <p className="text-sm font-semibold uppercase tracking-[0.18em] text-cyan-300">{eyebrow}</p>}
      <h2 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">{title}</h2>
      {text && <p className="mt-4 text-lg leading-relaxed text-slate-400">{text}</p>}
    </div>
  );
}

function FaqItem({ q, a, open, onToggle, id }) {
  return (
    <div className="border-b border-white/10">
      <h3>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={`${id}-panel`}
          id={`${id}-button`}
          className="flex w-full items-center justify-between gap-6 py-5 text-left text-base font-semibold text-white hover:text-cyan-200"
        >
          {q}
          <ChevronDown className={`h-5 w-5 flex-shrink-0 text-slate-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
        </button>
      </h3>
      <div id={`${id}-panel`} role="region" aria-labelledby={`${id}-button`} hidden={!open} className="pb-5 pr-10 leading-relaxed text-slate-400">
        {a}
      </div>
    </div>
  );
}

export default function PublicHome({ onRequest, onSection, onShowPrivacy, onShowTerms, onFeedback, onLogin, onRefund }) {
  const [openFaq, setOpenFaq] = useState(0);
  const year = new Date().getFullYear();

  return (
    <div className="bg-slate-950 text-slate-200">
      {/* Hero */}
      <section id="home" className="relative overflow-hidden pt-16" data-testid="hero">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <div className="absolute -top-40 left-1/2 h-[38rem] w-[60rem] -translate-x-1/2 rounded-full bg-blue-600/20 blur-3xl" />
          <div className="absolute right-[-10rem] top-40 h-[26rem] w-[26rem] rounded-full bg-cyan-500/10 blur-3xl" />
          <div className="absolute inset-0 bg-[linear-gradient(to_right,rgba(255,255,255,0.04)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.04)_1px,transparent_1px)] bg-[size:56px_56px] [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_70%)]" />
        </div>

        <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 pb-20 pt-16 sm:px-6 sm:pt-24 lg:grid-cols-[1.3fr_0.7fr] lg:px-8 lg:pb-28">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-cyan-400/25 bg-cyan-400/10 px-3.5 py-1.5 text-sm font-medium text-cyan-200">
              <MapPin className="h-4 w-4" /> Serving Montgomery County, Maryland
            </p>
            <h1 className="mt-6 text-[2.6rem] font-extrabold leading-[1.08] tracking-tight text-white sm:text-6xl lg:text-[3.4rem] xl:text-[3.9rem]">
              <span className="sr-only">Free Vending Machines for Your Business</span>
              <span aria-hidden="true">
                <span className="lg:whitespace-nowrap">Free Vending Machines</span>
                <br />
                for Your{' '}
                <span className="block sm:inline">
                  <RotatingWord className="bg-gradient-to-r from-cyan-300 via-sky-300 to-blue-400 bg-clip-text pb-2 text-transparent" />
                </span>
              </span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-slate-300 sm:text-xl">
              We install, stock and service modern snack and drink machines at zero cost to you. Love it, or we pick it up.
            </p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <button type="button" onClick={onRequest} className="inline-flex items-center justify-center gap-2 rounded-xl bg-cyan-400 px-7 py-4 text-base font-semibold text-slate-950 shadow-xl shadow-cyan-500/25 transition hover:bg-cyan-300" data-testid="hero-request">
                Request a Free Machine <ArrowRight className="h-5 w-5" />
              </button>
              <button type="button" onClick={() => onSection('how-it-works')} className="inline-flex items-center justify-center rounded-xl border border-white/15 px-7 py-4 text-base font-semibold text-white transition hover:bg-white/5">
                See How It Works
              </button>
            </div>
            <ul className="mt-9 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-400">
              {['$0 to install or run', 'We stock, clean and repair', 'Reply within 3 business days'].map((t) => (
                <li key={t} className="flex items-center gap-2"><Check className="h-4 w-4 text-cyan-300" /> {t}</li>
              ))}
            </ul>
          </div>

          <div className="relative">
            <div aria-hidden="true" className="absolute -inset-4 rounded-[2rem] bg-gradient-to-br from-cyan-400/20 via-blue-500/10 to-transparent blur-2xl" />
            <div className="relative rounded-3xl border border-white/10 bg-slate-900/70 p-7 shadow-2xl backdrop-blur sm:p-8">
              <p className="text-sm font-semibold uppercase tracking-[0.16em] text-cyan-300">Everything included</p>
              <p className="mt-2 text-2xl font-bold text-white">You provide the spot. We handle the rest.</p>
              <ul className="mt-6 space-y-4">
                {INCLUDED.map(({ icon: Icon, text }) => (
                  <li key={text} className="flex items-center gap-3.5">
                    <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-cyan-400/10 text-cyan-300 ring-1 ring-inset ring-cyan-400/20"><Icon className="h-5 w-5" /></span>
                    <span className="text-slate-200">{text}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-7 flex items-center justify-between rounded-2xl border border-white/10 bg-slate-950/60 px-5 py-4">
                <div>
                  <p className="text-xs uppercase tracking-wider text-slate-500">Your cost</p>
                  <p className="text-3xl font-extrabold text-white">$0</p>
                </div>
                <button type="button" onClick={onRequest} className="rounded-lg bg-white/10 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/15">Get Started</button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Who we serve */}
      <section aria-label="Who we serve" className="border-y border-white/5 bg-slate-900/40">
        <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
          <p className="text-center text-sm font-medium text-slate-500">A great fit for places where people wait, work, work out or gather</p>
          <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
            {SERVE.map(({ icon: Icon, label }) => (
              <li key={label} className="flex items-center justify-center gap-2 rounded-xl border border-white/5 bg-white/[0.02] px-3 py-3 text-sm font-medium text-slate-300">
                <Icon className="h-4 w-4 text-cyan-300" /> {label}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* About */}
      <section id="about" className="scroll-mt-16 py-24 sm:py-28">
        <div className="mx-auto grid max-w-7xl items-center gap-14 px-4 sm:px-6 lg:grid-cols-2 lg:px-8">
          <div>
            <SectionHeading center={false} eyebrow="About InnoVend" title="Modern vending, run by a local team" />
            <div className="mt-6 space-y-5 text-lg leading-relaxed text-slate-400">
              <p>InnoVend LLC places and maintains modern vending machines at businesses and communities throughout Montgomery County, Maryland. We are based in North Potomac.</p>
              <p>Our goal is simple: give your customers, members and employees easy access to snacks and drinks they love, and make your space better, all at zero cost to you.</p>
              <p>Touchscreen machines with UV sanitization and easy payment options, from coins to Apple Pay, bring real convenience to every location. We handle everything from installation to restocking, so you can focus on running your business.</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            {[
              { icon: Zap, title: 'Modern Technology', text: 'Touchscreens and UV sanitization' },
              { icon: ShieldCheck, title: 'Zero Cost', text: 'Free placement and maintenance' },
              { icon: Settings2, title: 'Customizable', text: 'A product mix tailored to you' },
              { icon: Truck, title: 'Full Service', text: 'We restock, clean and repair' },
            ].map(({ icon: Icon, title, text }) => (
              <div key={title} className="rounded-2xl border border-white/10 bg-slate-900/60 p-6">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400/20 to-blue-500/20 text-cyan-300"><Icon className="h-5 w-5" /></span>
                <p className="mt-4 font-semibold text-white">{title}</p>
                <p className="mt-1 text-sm text-slate-400">{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Services: benefits + how it works */}
      <section id="services" className="scroll-mt-16 border-t border-white/5 bg-slate-900/30 py-24 sm:py-28">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <SectionHeading eyebrow="Services" title="Why businesses choose InnoVend" text="Complete vending service that makes your space better for the people in it, at no cost to you." />
          <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {BENEFITS.map(({ icon: Icon, title, text }) => (
              <div key={title} className="group rounded-2xl border border-white/10 bg-slate-950/60 p-7 transition hover:border-cyan-400/30">
                <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-cyan-400/10 text-cyan-300 ring-1 ring-inset ring-cyan-400/20"><Icon className="h-6 w-6" /></span>
                <h3 className="mt-5 text-lg font-semibold text-white">{title}</h3>
                <p className="mt-2 leading-relaxed text-slate-400">{text}</p>
              </div>
            ))}
          </div>

          <div id="how-it-works" className="scroll-mt-24 pt-24">
            <SectionHeading eyebrow="How It Works" title="From request to stocked machine in four steps" />
            <ol className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map(({ icon: Icon, title, text }, i) => (
                <li key={title} className="relative rounded-2xl border border-white/10 bg-slate-950/60 p-7">
                  <div className="flex items-center justify-between">
                    <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400 to-blue-500 text-slate-950"><Icon className="h-6 w-6" /></span>
                    <span className="text-4xl font-extrabold text-white/10">0{i + 1}</span>
                  </div>
                  <h3 className="mt-5 text-lg font-semibold text-white">{title}</h3>
                  <p className="mt-2 leading-relaxed text-slate-400">{text}</p>
                </li>
              ))}
            </ol>
            <div className="mt-10 text-center">
              <button type="button" onClick={onRequest} className="inline-flex items-center gap-2 rounded-xl bg-cyan-400 px-6 py-3.5 font-semibold text-slate-950 hover:bg-cyan-300">
                Start Step One <ArrowRight className="h-5 w-5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Machines */}
      <section id="machines" className="scroll-mt-16 py-24 sm:py-28">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <SectionHeading eyebrow="Machines" title="The right machine for your space" text="State of the art machines in a range of sizes, picked to fit your location and traffic." />
          <div className="mt-14 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {MACHINES.map(({ icon: Icon, name, text, specs }) => (
              <article key={name} className="flex flex-col rounded-2xl border border-white/10 bg-slate-900/60 p-7">
                <div className="flex h-36 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500/15 via-cyan-400/10 to-transparent ring-1 ring-inset ring-white/5">
                  <Icon className="h-14 w-14 text-cyan-300" strokeWidth={1.5} />
                </div>
                <h3 className="mt-6 text-xl font-semibold text-white">{name}</h3>
                <p className="mt-2 text-slate-400">{text}</p>
                <ul className="mt-5 space-y-2 border-t border-white/10 pt-5 text-sm text-slate-300">
                  {specs.map((s) => <li key={s} className="flex items-center gap-2.5"><Check className="h-4 w-4 flex-shrink-0 text-cyan-300" /> {s}</li>)}
                </ul>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Products */}
      <section id="products" className="scroll-mt-16 border-t border-white/5 bg-slate-900/30 py-24 sm:py-28">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <SectionHeading eyebrow="Products" title="Popular snacks and drinks, stocked for you" text="A wide selection of the brands people reach for. Your mix can be customized." />
          <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {PRODUCTS.map(({ group, items }) => (
              <div key={group} className="rounded-2xl border border-white/10 bg-slate-950/60 p-7">
                <h3 className="font-semibold text-white">{group}</h3>
                <ul className="mt-4 flex flex-wrap gap-2">
                  {items.map((it) => <li key={it} className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 text-sm text-slate-300">{it}</li>)}
                </ul>
              </div>
            ))}
          </div>
          <p className="mt-8 text-center text-sm text-slate-500">Most items are priced from $1.00 to $3.00. Product selection can be customized for your location.</p>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="scroll-mt-16 py-24 sm:py-28">
        <div className="mx-auto grid max-w-7xl gap-12 px-4 sm:px-6 lg:grid-cols-[0.8fr_1.2fr] lg:px-8">
          <div>
            <SectionHeading center={false} eyebrow="FAQ" title="Questions, answered" text="Anything else on your mind? We are happy to help." />
            <a href={`mailto:${CONTACT_EMAIL}`} className="mt-6 inline-flex items-center gap-2 py-2 font-semibold text-cyan-300 hover:text-cyan-200"><Mail className="h-4 w-4" /> {CONTACT_EMAIL}</a>
          </div>
          <div className="border-t border-white/10">
            {FAQS.map((f, i) => (
              <FaqItem key={f.q} id={`faq-${i}`} q={f.q} a={f.a} open={openFaq === i} onToggle={() => setOpenFaq(openFaq === i ? -1 : i)} />
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="px-4 pb-24 sm:px-6 lg:px-8">
        <div className="relative mx-auto max-w-7xl overflow-hidden rounded-3xl bg-gradient-to-br from-blue-600 via-blue-600 to-cyan-500 px-6 py-16 text-center shadow-2xl sm:px-12">
          <div aria-hidden="true" className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-white/10 blur-2xl" />
          <h2 className="relative text-3xl font-bold tracking-tight text-white sm:text-4xl">Ready for a free machine?</h2>
          <p className="relative mx-auto mt-4 max-w-xl text-lg text-blue-50">Tell us about your location. We reply within 3 business days.</p>
          <div className="relative mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <button type="button" onClick={onRequest} className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-7 py-4 font-semibold text-blue-700 shadow-lg hover:bg-blue-50">
              Request a Free Machine <ArrowRight className="h-5 w-5" />
            </button>
            <a href={`mailto:${CONTACT_EMAIL}`} className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/40 px-7 py-4 font-semibold text-white hover:bg-white/10">
              <Mail className="h-5 w-5" /> Email Us
            </a>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-white/10 bg-slate-950">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr] lg:px-8">
          <div>
            <Logo withLLC />
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-slate-400">Innovating convenience, one vend at a time. Free vending machine placement and service for Montgomery County, Maryland.</p>
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">Contact</h2>
            <ul className="mt-4 space-y-3 text-sm text-slate-400">
              <li><a href={`mailto:${CONTACT_EMAIL}`} className="inline-flex items-center gap-2 py-1.5 hover:text-white"><Mail className="h-4 w-4" /> {CONTACT_EMAIL}</a></li>
              <li className="flex items-start gap-2"><MapPin className="mt-0.5 h-4 w-4 flex-shrink-0" /> Based in North Potomac, MD. Serving Montgomery County.</li>
              <li className="flex items-center gap-2"><Clock className="h-4 w-4" /> We reply within 3 business days</li>
            </ul>
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">Links</h2>
            <ul className="mt-4 space-y-3 text-sm text-slate-400">
              <li><button type="button" onClick={onRequest} className="inline-block py-1.5 hover:text-white">Request a Machine</button></li>
              <li><button type="button" onClick={onLogin} className="inline-block py-1.5 hover:text-white">Client Log In</button></li>
              <li><button type="button" onClick={onShowPrivacy} className="inline-block py-1.5 hover:text-white">Privacy Policy</button></li>
              <li><button type="button" onClick={onShowTerms} className="inline-block py-1.5 hover:text-white">Terms of Service</button></li>
              <li><button type="button" onClick={onRefund} className="inline-block py-1.5 hover:text-white">Request a Refund</button></li>
              <li><button type="button" onClick={onFeedback} className="inline-block py-1.5 hover:text-white">Report a Website Issue</button></li>
            </ul>
          </div>
        </div>
        <div className="border-t border-white/5">
          <p className="mx-auto max-w-7xl px-4 py-6 text-center text-sm text-slate-500 sm:px-6 lg:px-8">&copy; {year} InnoVend LLC. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}
