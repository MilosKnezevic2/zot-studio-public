// Standalone fake website used as iframe srcdoc in the live-preview /
// responsive-test mockup. No JS, no external resources.
//
// variant 'after'  – polished, fully responsive.
// variant 'before' – identical, but with a deliberate phone-only bug:
//                    the long compound heading uses a fixed font-size with
//                    word-break: break-all, and the services grid never
//                    collapses (3 narrow columns -> horizontal overflow).

const TOOTH =
  '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3c-2.5 0-4 2-4 4.5 0 3 1.4 4.2 2 7 .5 2.6 1 6.5 2.8 6.5 1.6 0 1.7-4.6 4.2-4.6s2.6 4.6 4.2 4.6c1.8 0 2.3-3.9 2.8-6.5.6-2.8 2-4 2-7C21 5 19.5 3 17 3c-2 0-3 1.2-5 1.2S9 3 7 3z"/></svg>';

const SERVICES = [
  ['Check-ups & hygiene', 'Professional cleaning, advice and prevention for healthy teeth and gums for years to come.'],
  ['Implants', 'Fixed replacement teeth on implants, carefully planned with digital 3D imaging.'],
  ['Cosmetic dentistry', 'Whitening, veneers and tooth-coloured fillings for a natural, bright smile.'],
  ['Children\'s dentistry', 'Gentle treatment in a calm setting, so even the youngest patients like to come.'],
  ['Root canal treatment', 'Modern endodontics under the microscope, to keep your own tooth as long as possible.'],
  ['Crowns & bridges', 'High-quality ceramic restorations, made precisely together with our own lab.'],
];

const TEAM = [
  ['JM', 'Dr. Jane Miller', 'Practice owner, implants', '#0f5e63,#3aa39a'],
  ['TB', 'Dr. Tom Baker', 'General dentistry', '#1d7a74,#8fd8c6'],
  ['AL', 'Anna Lee', 'Dental hygienist', '#4c9f8f,#cdeee2'],
  ['SP', 'Sam Park', 'Dental assistant', '#2b6f86,#a5d8e6'],
];

const HOURS = [
  ['Monday', '07:30 – 18:00'],
  ['Tuesday', '07:30 – 18:00'],
  ['Wednesday', '07:30 – 12:00'],
  ['Thursday', '07:30 – 20:00'],
  ['Friday', '07:30 – 17:00'],
  ['Saturday', 'by appointment'],
];

const BASE_CSS = `
*,*::before,*::after{box-sizing:border-box}
html{scrollbar-width:thin;-webkit-text-size-adjust:100%}
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;color:#1c2b2d;background:#fbfdfc;line-height:1.6;font-size:16px}
a{color:inherit;text-decoration:none}
.wrap{max-width:1160px;margin:0 auto;padding:0 28px}
.btn{display:inline-flex;align-items:center;gap:8px;padding:12px 22px;border-radius:999px;font-weight:600;font-size:15px;white-space:nowrap}
.btn-p{background:#0f5e63;color:#fff;box-shadow:0 6px 18px rgba(15,94,99,.25)}
.btn-g{background:#fff;color:#0f5e63;border:1px solid #cfe6e1}
header{position:sticky;top:0;z-index:5;background:rgba(251,253,252,.92);backdrop-filter:blur(8px);border-bottom:1px solid #e6f0ee}
.nav{display:flex;align-items:center;gap:32px;height:72px}
.logo{display:flex;align-items:center;gap:10px;font-weight:700;color:#0f5e63;font-size:17px;letter-spacing:-.01em}
.logo i{display:grid;place-items:center;width:38px;height:38px;border-radius:12px;background:#e3f4ef;color:#0f5e63}
.logo small{display:block;font-weight:500;color:#5b7375;font-size:12px;letter-spacing:.02em}
.links{display:flex;gap:26px;margin-left:auto;font-size:15px;color:#3b5153}
.links a:hover{color:#0f5e63}
.burger{display:none;margin-left:auto;width:42px;height:42px;border-radius:12px;border:1px solid #d6e8e4;place-items:center;background:#fff}
.burger span,.burger span::before,.burger span::after{display:block;width:18px;height:2px;background:#0f5e63;border-radius:2px;position:relative;content:""}
.burger span::before{position:absolute;top:-6px}.burger span::after{position:absolute;top:6px}
.hero{padding:72px 0 64px;background:radial-gradient(900px 400px at 85% 0,#e3f6f0 0,transparent 70%)}
.hero .wrap{display:grid;grid-template-columns:1.05fr 1fr;gap:56px;align-items:center}
.eyebrow{display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:600;color:#0f5e63;background:#e3f4ef;padding:6px 12px;border-radius:999px;letter-spacing:.02em}
.eyebrow::before{content:"";width:7px;height:7px;border-radius:50%;background:#2fb39a}
h1{font-size:52px;line-height:1.08;letter-spacing:-.025em;margin:18px 0 18px;color:#0c3e42}
h1 em{font-style:normal;color:#1f8c80}
.lead{font-size:18px;color:#4a6062;max-width:520px;margin:0 0 28px}
.cta{display:flex;flex-wrap:wrap;gap:12px}
.stats{display:flex;gap:36px;margin-top:36px;padding-top:24px;border-top:1px solid #e3eeec}
.stats b{display:block;font-size:24px;color:#0c3e42}.stats span{font-size:13px;color:#5b7375}
.photo{position:relative;aspect-ratio:5/4;border-radius:24px;overflow:hidden;background:linear-gradient(150deg,#cdeee2 0,#8fd0c3 45%,#2c8f86 100%);box-shadow:0 30px 60px -20px rgba(15,94,99,.35)}
.photo svg{position:absolute;inset:0;width:100%;height:100%}
.badge{position:absolute;left:-18px;bottom:28px;display:flex;align-items:center;gap:12px;background:#fff;padding:14px 18px;border-radius:16px;box-shadow:0 14px 34px rgba(12,62,66,.18)}
.badge i{display:grid;place-items:center;width:40px;height:40px;border-radius:12px;background:#ffe9e4;color:#d9533c;font-style:normal;font-weight:800}
.badge small{display:block;font-size:12px;color:#5b7375}.badge b{color:#0c3e42}
.photo-wrap{position:relative}
section{padding:80px 0}
.sec-head{max-width:860px;margin-bottom:40px}
.sec-head p{max-width:640px}
.sec-head p{color:#53696b;margin:0}
.kicker{font-size:13px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#2a9d8f}
h2{line-height:1.15;letter-spacing:-.02em;color:#0c3e42;margin:8px 0 12px}
.grid{display:grid;gap:22px}
.card{background:#fff;border:1px solid #e5efed;border-radius:16px;padding:26px;box-shadow:0 2px 4px rgba(12,62,66,.03),0 12px 28px -12px rgba(12,62,66,.12)}
.card .ic{display:grid;place-items:center;width:46px;height:46px;border-radius:14px;background:#e3f4ef;color:#0f5e63;margin-bottom:16px}
.card h3{margin:0 0 8px;font-size:18px;color:#0c3e42}
.card p{margin:0;font-size:15px;color:#53696b}
.card .more{display:inline-block;margin-top:14px;font-size:14px;font-weight:600;color:#1f8c80}
#practice{background:#f1f8f6}
.team{grid-template-columns:repeat(4,1fr)}
.member{text-align:center;padding:28px 18px}
.av{width:96px;height:96px;margin:0 auto 14px;border-radius:50%;display:grid;place-items:center;color:#fff;font-weight:700;font-size:26px;letter-spacing:.04em;box-shadow:0 0 0 6px #fff,0 0 0 7px #d9ece8}
.member h3{font-size:16px}.member p{font-size:14px}
.urgent{background:linear-gradient(120deg,#0f5e63,#17807a);color:#fff;border-radius:24px;padding:40px 44px;display:flex;align-items:center;gap:32px;justify-content:space-between}
.urgent h2{color:#fff;margin:0 0 6px;font-size:28px}
.urgent p{margin:0;color:#cfeee8;max-width:560px}
.urgent .btn{background:#fff;color:#0f5e63}
.info{grid-template-columns:1fr 1fr}
.hours{width:100%;border-collapse:collapse;font-size:15px}
.hours td{padding:11px 0;border-bottom:1px dashed #dbe9e6}
.hours td:last-child{text-align:right;font-weight:600;color:#0c3e42}
.hours tr:last-child td{border-bottom:0}
.card h3.big{font-size:21px;margin-bottom:14px}
.contact dl{margin:0 0 22px;display:grid;grid-template-columns:auto 1fr;gap:10px 18px;font-size:15px}
.contact dt{color:#5b7375}.contact dd{margin:0;font-weight:600;color:#0c3e42}
.map{height:140px;border-radius:12px;margin-bottom:20px;background:linear-gradient(90deg,transparent 48%,#fff 48%,#fff 52%,transparent 52%),linear-gradient(0deg,transparent 46%,#fff 46%,#fff 50%,transparent 50%),linear-gradient(135deg,#dff1ec,#c4e5dc);position:relative}
.map::after{content:"";position:absolute;left:50%;top:48%;width:22px;height:22px;margin:-22px 0 0 -11px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:#d9533c;box-shadow:0 4px 10px rgba(0,0,0,.2)}
footer{background:#0b3a3d;color:#b9d6d2;padding:48px 0 28px;font-size:14px}
.fgrid{display:grid;grid-template-columns:1.4fr 1fr 1fr;gap:32px}
footer h4{color:#fff;margin:0 0 10px;font-size:15px}
footer p{margin:0 0 6px}
footer .logo{color:#fff}footer .logo i{background:#155a5e;color:#9fe3d3}footer .logo small{color:#9cbdb9}
.legal{margin-top:36px;padding-top:20px;border-top:1px solid #1d5256;display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;color:#86aaa6;font-size:13px}
@media (max-width:1024px){
 h1{font-size:44px}
 .hero .wrap{gap:36px}
 .team{grid-template-columns:repeat(2,1fr)}
}
@media (max-width:860px){
 .links,.nav .btn{display:none}
 .burger{display:grid}
 .hero{padding:48px 0}
 .hero .wrap{grid-template-columns:1fr}
 .photo-wrap{max-width:560px}
 .badge{left:16px}
 .urgent{flex-direction:column;align-items:flex-start;padding:32px}
 .info{grid-template-columns:1fr}
 .fgrid{grid-template-columns:1fr 1fr}
 .fgrid>div:first-child{grid-column:1/-1}
}
@media (max-width:600px){
 .wrap{padding:0 18px}
 section{padding:56px 0}
 h1{font-size:34px}
 .lead{font-size:16px}
 .stats{gap:22px}
 .stats b{font-size:20px}
 .av{width:72px;height:72px;font-size:20px}
 .member{padding:22px 12px}
 .urgent{padding:26px 22px;border-radius:18px}
 .urgent h2{font-size:23px}
 .fgrid{grid-template-columns:1fr}
}
`;

// Shared by the extra pages (form, page head, team call to action).
const PAGE_CSS = `
.links a.cur{color:#0f5e63;font-weight:700}
.pagehead{padding-bottom:0}
.form{display:grid;gap:14px;margin-top:6px}
.form label{display:grid;gap:6px;font-weight:600;color:#3b5153;font-size:14px}
.form input,.form textarea{font-family:inherit;padding:12px 14px;border-radius:12px;border:1px solid #cfe6e1;background:#fff;width:100%;min-height:48px;color:#1c2b2d}
.form textarea{min-height:110px;resize:vertical}
.teamcta{margin-top:36px;text-align:center}
.breadcrumb{font-size:13px;color:#5b7375;margin-bottom:10px}
`;

// Polished: fluid headings, proper hyphenation, grid collapses, comfortable touch targets.
const AFTER_CSS = `
.form input,.form textarea{font-size:16px}
.teamcta .btn{white-space:normal;text-align:center;justify-content:center}
.card .more,footer p a{display:inline-flex;align-items:center;min-height:44px;min-width:44px}
.card .more{margin-top:6px}
.logo{min-height:44px}
h2{font-size:clamp(1.55rem,1.1rem + 2.2vw,2.5rem);overflow-wrap:break-word;hyphens:auto;-webkit-hyphens:auto}
.services{grid-template-columns:repeat(3,1fr)}
@media (max-width:1024px){.services{grid-template-columns:repeat(2,1fr)}}
@media (max-width:600px){.services{grid-template-columns:1fr}}
`;

// Buggy: fixed px heading sizes (tablet rule, but phone forgotten) +
// break-all, and the services grid never collapses.
const BEFORE_CSS = `
.form input,.form textarea{font-size:14px}
.legal{font-size:11px}
h2{font-size:36px;word-break:break-all}
@media (max-width:1024px){h2{font-size:32px}}
.services{grid-template-columns:repeat(3,minmax(170px,1fr))}
`;

function card([title, text]) {
  return `<article class="card"><div class="ic">${TOOTH}</div><h3>${title}</h3><p>${text}</p><a class="more" data-route="/contact" href="#">Learn more →</a></article>`;
}

// The demo site has several pages so that checks can report problems per page path.
export const SITE_PAGES = [
  { route: '', title: 'Home' },
  { route: '/services', title: 'Services' },
  { route: '/team', title: 'Team' },
  { route: '/emergency', title: 'Emergency' },
  { route: '/contact', title: 'Contact' },
];
export const isSiteRoute = (r) => SITE_PAGES.some(p => p.route === r);
export const pagePath = (base, route) => {
  const b = String(base || '/').replace(/\/+$/, '');
  return (b + (route || '')) || '/';
};

function member([ini, name, role, grad]) {
  return `<article class="card member"><div class="av" style="background:linear-gradient(135deg,${grad})">${ini}</div><h3>${name}</h3><p>${role}</p></article>`;
}

const HERO_ART = `<svg viewBox="0 0 500 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
<circle cx="400" cy="70" r="120" fill="#fff" opacity=".18"/>
<circle cx="80" cy="360" r="150" fill="#0f5e63" opacity=".18"/>
<rect x="60" y="250" width="380" height="150" rx="18" fill="#fff" opacity=".22"/>
<path d="M300 140c0-40 30-60 60-60s60 20 60 60v120h-120z" fill="#f4fbf9" opacity=".9"/>
<circle cx="360" cy="70" r="30" fill="#f6d9c4"/>
<path d="M150 170c0-38 28-56 56-56s56 18 56 56v110H150z" fill="#0f5e63" opacity=".85"/>
<circle cx="206" cy="98" r="28" fill="#eac2a6"/>
<rect x="180" y="190" width="52" height="8" rx="4" fill="#cdeee2"/>
<path d="M248 220h150" stroke="#fff" stroke-width="6" stroke-linecap="round" opacity=".7"/>
<circle cx="120" cy="120" r="10" fill="#fff" opacity=".5"/><circle cx="450" cy="230" r="6" fill="#fff" opacity=".6"/>
</svg>`;

export function fakeSiteHtml({ variant = 'after', page = '' } = {}) {
  const before = variant === 'before';
  const route = isSiteRoute(page) ? page : '';
  const heading = before
    ? 'Our interdisciplinary dental treatments'
    : 'Our inter&shy;disciplinary dental treatments';
  const nav = (r, label) => `<a data-route="${r}" href="#"${r === route ? ' class="cur"' : ''}>${label}</a>`;

  const hero = `<div class="hero"><div class="wrap">
<div>
<span class="eyebrow">Dental practice in Springfield</span>
<h1>Healthy teeth, a <em>relaxed</em> smile.</h1>
<p class="lead">Modern dentistry with time for you: from check-ups to implants, we look after you and your family personally, gently and openly.</p>
<div class="cta"><a class="btn btn-p" data-route="/contact" href="#">Book an appointment</a><a class="btn btn-g" data-route="/services" href="#">Our services</a></div>
<div class="stats"><div><b>25+</b><span>years of experience</span></div><div><b>4.9 ★</b><span>patient rating</span></div><div><b>6</b><span>specialists</span></div></div>
</div>
<div class="photo-wrap"><div class="photo">${HERO_ART}</div>
<div class="badge"><i>!</i><div><small>Emergency?</small><b>555 0100</b></div></div></div>
</div></div>`;

  const services = (list, cls = '') => `<section id="services" class="${cls}"><div class="wrap">
<div class="sec-head"><span class="kicker">Services</span><h2>${heading}</h2>
<p>The full range of modern dentistry under one roof, with digital X-rays, an intraoral scanner and our own hygiene team.</p></div>
<div class="grid services">${list.map(card).join('')}</div>
</div></section>`;

  const team = `<section id="practice"><div class="wrap" id="team">
<div class="sec-head"><span class="kicker">Practice &amp; team</span><h2>Personal care in the heart of Springfield</h2>
<p>Since 1998 we have been the dental practice for the whole valley. Our team takes time for your questions.</p></div>
<div class="grid team">${TEAM.map(member).join('')}</div>
<div class="teamcta"><a class="btn btn-p" data-route="/contact" href="#">Book your free first consultation online today</a></div>
</div></section>`;

  const urgent = `<section id="emergency"><div class="wrap">
<div class="urgent"><div><h2>Toothache? We help fast.</h2>
<p>With acute pain you usually get an emergency appointment the same day. Outside opening hours, call the regional dental emergency service.</p></div>
<a class="btn" data-route="/contact" href="#">Emergency: 555 0100</a></div>
</div></section>`;

  const hours = `<div class="card"><h3 class="big">Opening hours</h3>
<table class="hours">${HOURS.map(([d, h]) => `<tr><td>${d}</td><td>${h}</td></tr>`).join('')}</table></div>`;

  const contact = `<section id="contact"><div class="wrap">
<div class="sec-head"><span class="kicker">Appointments &amp; contact</span><h2>We look forward to your visit</h2></div>
<div class="grid info">
${hours}
<div class="card contact"><h3 class="big">Contact</h3>
<div class="map" aria-hidden="true"></div>
<dl><dt>Address</dt><dd>12 Maple Street, Springfield</dd><dt>Phone</dt><dd>+1 555 0100</dd><dt>Email</dt><dd>hello@maple-dental.example</dd><dt>Getting here</dt><dd>2 min from the station, parking available</dd></dl>
</div>
<div class="card" style="grid-column:1/-1"><h3 class="big">Request an appointment</h3>
<form class="form" onsubmit="return false">
<label>Name<input name="name" autocomplete="name" placeholder="First and last name"></label>
<label>Email<input name="email" type="email" autocomplete="email" placeholder="name@example.com"></label>
<label>Phone (optional)<input name="tel" type="tel" autocomplete="tel" placeholder="+1"></label>
<label>How can we help?<textarea name="msg" placeholder="Tell us what you need"></textarea></label>
<div><button class="btn btn-p" type="submit" style="border:0;cursor:pointer;font-family:inherit">Book online</button></div>
</form></div>
</div>
</div></section>`;

  const body = {
    '': hero + services(SERVICES.slice(0, 3)) + urgent,
    '/services': services(SERVICES, 'pagehead'),
    '/team': team,
    '/emergency': urgent + `<section style="padding-top:0"><div class="wrap"><div class="grid info">${hours}</div></div></section>`,
    '/contact': contact,
  }[route];
  const pageTitle = (SITE_PAGES.find(p => p.route === route) || SITE_PAGES[0]).title;

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${route ? pageTitle + ' – ' : ''}Maple Street Dental – your dental practice in Springfield</title>
<style>${BASE_CSS}${PAGE_CSS}${before ? BEFORE_CSS : AFTER_CSS}</style></head>
<body>
<header><div class="wrap nav">
<a class="logo" data-route="" href="#"><i>${TOOTH}</i><span>Maple Street Dental<small>Dentistry in Springfield</small></span></a>
<nav class="links">${nav('/services', 'Services')}${nav('/team', 'Team')}${nav('/emergency', 'Emergency')}${nav('/contact', 'Contact')}</nav>
<a class="btn btn-p" data-route="/contact" href="#">Book an appointment</a>
<span class="burger" aria-label="Menu"><span></span></span>
</div></header>
<main id="top">
${body}
</main>

<footer><div class="wrap">
<div class="fgrid">
<div><a class="logo" data-route="" href="#"><i>${TOOTH}</i><span>Maple Street Dental<small>Dentistry in Springfield</small></span></a>
<p style="margin-top:14px;max-width:320px">Modern, gentle dentistry for the whole family, right in Springfield.</p></div>
<div><h4>Practice</h4><p>12 Maple Street</p><p>Springfield</p><p>+1 555 0100</p></div>
<div><h4>Links</h4><p><a data-route="/services" href="#">Services</a></p><p><a data-route="/team" href="#">Team</a></p><p><a data-route="/emergency" href="#">Emergency</a></p></div>
</div>
<div class="legal"><span>© 2026 Maple Street Dental (a fictional practice)</span><span>Imprint · Privacy · Cookie settings</span></div>
</div></footer>
</body></html>`;
}

export default fakeSiteHtml;
