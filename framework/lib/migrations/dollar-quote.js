export function dollarQuote(body, tag = '') {
  let delimiter = `$${tag}$`;
  for (let attempt = 0; closesEarly(body, delimiter); attempt++) delimiter = `$${tag || 'fby'}${attempt || ''}$`;
  return `${delimiter}${body}${delimiter}`;
}

function closesEarly(body, delimiter) {
  return `${body}${delimiter}`.indexOf(delimiter) < body.length;
}
