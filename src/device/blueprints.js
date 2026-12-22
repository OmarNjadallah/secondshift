// Each kind of process, rethought from a blank page. The question for every step is:
// if this were built today with AI, would the step exist, and who would do it?
//
// target: share of today's time the new design aims to remove, [careful, stretch].
// These are design targets to test in a pilot. They are not measured results.
// flow: [lane, step]. Lanes: you, ai, tools. A step starting with "?" is a decision.

export const BLUEPRINTS = {
  requests: {
    name: 'Answer people', kinds: ['email', 'chat'], target: [0.18, 0.4],
    outcome: 'Everyone who needs an answer gets the right one, and you only see what needs you.',
    old: 'You open the inbox to find out what your work is.',
    steps: [
      ['Check for new messages', 'remove', 'AI watches, so there is nothing to check'],
      ['Read and sort each one', 'ai', 'Sorting follows rules you can write down'],
      ['Look up the background', 'ai', 'The answer is usually in an older message or document'],
      ['Decide what to say', 'you', 'Promises, prices and people are your call'],
      ['Write the reply', 'ai', 'You edit a draft instead of starting from nothing'],
    ],
    flow: [['tools', 'Message arrives'], ['ai', 'Sort it and find the background'], ['ai', 'Draft the reply'], ['you', '?Right answer?'], ['tools', 'Send, and log it'], ['ai', 'Learn from your edits']],
    guard: 'AI never sends. Anything about money, contracts or people always waits for you.',
    first: 'Let AI draft replies to your most common kind of request, twice a day in one batch.',
  },
  records: {
    name: 'Keep records up to date', kinds: ['admin', 'sheets'], target: [0.3, 0.7],
    outcome: 'The numbers are right without anyone typing them twice.',
    old: 'You are the link between two tools that do not talk to each other.',
    steps: [
      ['Spot the new information', 'remove', 'Its arrival starts the process'],
      ['Copy it to the other tool', 'ai', 'AI reads it once and fills the fields'],
      ['Check for mistakes', 'ai', 'Totals, duplicates and missing fields are rules'],
      ['Fix the odd cases', 'you', 'Only the ones AI is unsure about'],
      ['Build the summary', 'remove', 'It is always up to date, so nobody builds it'],
    ],
    flow: [['tools', 'New information arrives'], ['ai', 'Read it and fill the fields'], ['ai', 'Check totals and duplicates'], ['you', '?Odd case?'], ['tools', 'Save to the record'], ['tools', 'Summary updates itself']],
    guard: 'Every change is logged and can be undone. AI gets access to these records only.',
    first: 'Run AI beside you for two weeks on one record type, and compare its entries with yours.',
  },
  documents: {
    name: 'Research and write', kinds: ['writing', 'slides', 'research'], target: [0.25, 0.5],
    outcome: 'A decision-ready document, with sources, from a short brief.',
    old: 'Most of the time goes to collecting and formatting, not thinking.',
    steps: [
      ['Say what the document must decide', 'you', 'This is the thinking only you can do'],
      ['Search and read the sources', 'ai', 'AI reads widely and keeps the links'],
      ['Write the first draft', 'ai', 'From your brief and earlier documents'],
      ['Format it', 'remove', 'Templates do it'],
      ['Challenge and approve', 'you', 'You own the argument'],
    ],
    flow: [['you', 'Write a five-line brief'], ['ai', 'Read sources, keep links'], ['ai', 'Draft in your template'], ['ai', 'Check claims against sources'], ['you', '?Ready to share?'], ['tools', 'Publish']],
    guard: 'Every fact keeps its link. A claim without a source is marked before you see it.',
    first: 'Use a five-line brief for your next three documents, and time them.',
  },
  software: {
    name: 'Build and ship software', kinds: ['coding'], target: [0.25, 0.4],
    outcome: 'Small, tested changes reach users every day.',
    old: 'You type every step yourself, including the ones that never change.',
    steps: [
      ['Describe the change and how to test it', 'you', 'A clear task is the new code'],
      ['Write the code and tests', 'ai', 'For small, well-described tasks'],
      ['Run checks', 'remove', 'They run on every change by themselves'],
      ['Review the change', 'you', 'You stay responsible for what ships'],
      ['Release', 'ai', 'A script does it, after your approval'],
    ],
    flow: [['you', 'Describe change and test'], ['ai', 'Write code and tests'], ['tools', 'Run checks'], ['ai', 'Fix what failed'], ['you', '?Good to ship?'], ['tools', 'Release, watch for errors']],
    guard: 'AI works on a branch, never on the live system. You approve every release.',
    first: 'Give AI one small bug a day, and track how many you ship without rewriting.',
  },
  meetings: {
    name: 'Decide together', kinds: ['meetings'], target: [0, 0.25],
    outcome: 'Decisions are made, written down and followed up.',
    old: 'Meetings are used to share news that could be read.',
    steps: [
      ['Share status', 'remove', 'AI writes it from the work itself'],
      ['Prepare', 'ai', 'A one-page brief with the open question'],
      ['Discuss and decide', 'you', 'This is the reason to meet'],
      ['Take notes', 'ai', 'With everyone\u2019s consent'],
      ['Chase the follow-ups', 'ai', 'Reminders go out by themselves'],
    ],
    flow: [['ai', 'Write status from the work'], ['you', '?Is there a decision to make?'], ['ai', 'Prepare a one-page brief'], ['you', 'Meet and decide'], ['ai', 'Notes and actions'], ['tools', 'Reminders']],
    guard: 'Everyone agrees before anything is recorded.',
    first: 'Replace one weekly status meeting with a written update.',
  },
};

// Read on 22 December 2026. Each says who was measured, because an average is only useful if it is comparable.
export const BENCHMARKS = {
  focus: { value: '13m 7s', text: 'average focused session, 163,638 employees, 2025 data', source: 'ActivTrak 2026', url: 'https://www.activtrak.com/news/state-of-the-workplace-ai-accelerating-work/' },
  together: { value: '52m a day', text: 'meetings, chat and messaging, 163,638 employees, 2025 data', source: 'ActivTrak 2026', url: 'https://www.activtrak.com/news/state-of-the-workplace-ai-accelerating-work/' },
  aiShare: { value: '7% to 10%', text: 'of time in AI tools goes with the highest productivity. Only 3% of AI users are there', source: 'ActivTrak 2026', url: 'https://www.activtrak.com/news/state-of-the-workplace-ai-accelerating-work/' },
  saved: { value: '2.2%', text: 'of work hours, reported by US workers, mid 2026', source: 'St. Louis Fed', url: 'https://fred.stlouisfed.org/blog/2026/08/does-generative-ai-save-time-at-work' },
};
export const REDESIGN_FACT = {
  text: 'Nearly three quarters of the companies that profit most from AI say they fundamentally redesigned their workflows. About a quarter of the others did.',
  source: 'McKinsey, State of AI 2026', url: 'https://www.mckinsey.com/capabilities/quantumblack/our-insights/the-state-of-ai/',
};
