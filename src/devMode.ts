export function hasDevModeArg(args: string): boolean {
  return args.split(/[\s,]+/).includes('--git');
}

export function removeDevModeArg(args: string): string {
  return args.split(',')
    .map((part) => part.replace(/(^|\s)--git(?=\s|$)/g, '$1').trim())
    .filter(Boolean)
    .join(', ');
}
