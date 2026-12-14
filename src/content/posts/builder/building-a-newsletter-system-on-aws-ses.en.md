---
title: "How I Used Claude to Set Up My Newsletter on AWS SES"
tldr: "I don't write backend code, but I didn't want Substack owning my subscriber list, cutting into paid subscriptions, or pushing other people's newsletters into my readers' inboxes, so I had Claude build my own sending system on AWS SES. This is a plain-language look at what AWS SES is, why I walked away from Substack, and what Claude handled that I never could have done alone."
description: "A non-technical look at why I left Substack for AWS SES, and how Claude built the whole sending system for me."
category: "Builder"
themes: ["building-in-public"]
tags: ["aws-ses", "newsletter", "claude", "email-infrastructure", "no-code"]
publishedAt: 2026-12-14
draft: false
lang: "en"
translationKey: "building-a-newsletter-system-on-aws-ses"
---

I don't write backend code for a living, and I'd never touched AWS before this project. But I didn't want to keep paying a newsletter platform a monthly fee just to rent my own subscriber list back from them. So I sat down with Claude, and we built the whole sending system on Amazon's own email service, AWS SES, together.

**What AWS SES actually is**\
Think of it as Amazon's own post office. A normal newsletter platform bundles writing, scheduling, and sending into one monthly subscription. AWS SES only does one job, it sends the email and tells you what happened to it, whether it bounced, whether someone marked it as spam, whether it actually arrived. Everything else, the subscriber list, the scheduling, the unsubscribe page, had to be built around it.

**Why bother with SES instead of a normal newsletter tool**\
A few things convinced me,

- **Cheaper**: most newsletter platforms charge a flat monthly fee that climbs as the list grows, SES charges per email sent, a tiny fraction of a cent each time.
- **I own the list, fully**: it lives in a database I control, not inside a product that could change its pricing, drop a feature, or lock my list behind an export button.
- **Nothing is locked down**: the signup form, the confirmation email, the unsubscribe page are all mine to change, because none of them is a platform's template.
- **It scales without extra work**: SES is built by Amazon to send huge volumes of mail reliably, so the same system that sends to ten people today doesn't need rebuilding to send to ten thousand.

The tradeoff is just as real, none of this comes pre-built. A real newsletter platform hands you a working, inbox-friendly system on day one. AWS SES hands you a plain sending tool and expects everything else to be built around it.

**Why not just use Substack**\
Substack was the obvious alternative, so it's worth saying plainly why I didn't go that way.

- **It takes a cut**: Substack keeps a percentage of any paid subscription, on top of the usual payment processing fees, so monetizing through it means giving away part of the revenue before it ever reaches me.
- **Growth isn't fully mine**: the recommendation network and the Notes feed can put other people's newsletters in front of my readers, and mine in front of theirs, which is good for discovery but means the algorithm, not me, decides some of who sees what.
- **The platform can change under me**: a pricing change, a policy change, a feature quietly discontinued, all of that risk sits on top of a list I didn't build myself.
- **It's not really part of this site**: this site already has its own archive, its own categories, its own bilingual structure. A newsletter living on Substack would always be a separate thing linked from here, not one piece of the same whole.

None of this makes Substack a bad choice for most people, it's a genuinely good product. These reasons just added up, for this particular site, to a preference for owning the pipe instead of renting a spot on someone else's.

**This is the part Claude actually did**\
I'm not exaggerating when I say Claude built this, not me. I described what I wanted in plain language, a newsletter that sends in two languages, that respects anyone who clicks unsubscribe, that never accidentally sends the same issue to someone twice, and Claude turned that into a real, working system, end to end.

That included the parts I couldn't have managed alone even with a tutorial open in another tab. Claude walked through the AWS account settings with me, step by step, to verify my sending domain and request the approval Amazon requires before a new account is allowed to send real mail. It wrote the code that signs every request so Amazon's servers accept it. It built a listener that Amazon notifies every time an email bounces, gets marked as spam, or gets opened, and taught that listener to check a notification is genuinely from Amazon before trusting a single word of it.

It also thought of things I never would have known to ask for. A brand-new sending domain has no track record yet, so blasting the whole list on day one would get flagged as spam, so Claude built in a way to send to a small slice of the list first and widen it gradually. It made sure a retried or interrupted send could never reach the same person twice. It added the exact headers that let Gmail and Yahoo show a real one-click unsubscribe button, instead of forcing someone to click through to a web page first.

**What I actually did**\
My part was closer to being a product manager than an engineer. I said what mattered, people's trust, their right to leave cleanly, the reputation of my own domain, and Claude made the technical decisions that protected those things. I never wrote a line of the signing code or the notification logic myself. I read it, asked questions when something didn't make sense, and approved it.

**Where it landed**\
A system I understand well enough to explain, that costs almost nothing to run, and that nobody but me can take away. That's the part that actually mattered, not the code itself, but the fact that building this no longer required knowing how to write it.
