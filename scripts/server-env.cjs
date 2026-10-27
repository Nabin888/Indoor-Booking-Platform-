// Keep operator-authored quoting intact, including NestSMS template JSON.
function withServerOverrides(contents, overrides) {
  let result = contents;
  for (const [key, value] of Object.entries(overrides)) {
    if (!['PORT', 'DATABASE_URL', 'REDIS_URL'].includes(key))
      throw new Error('Unsupported runtime override');
    const line = `${key}=${JSON.stringify(String(value))}`;
    const pattern = new RegExp(`^${key}=.*$`, 'm');
    result = pattern.test(result)
      ? result.replace(pattern, () => line)
      : `${result.trimEnd()}\n${line}\n`;
  }
  return result;
}
module.exports = { withServerOverrides };
