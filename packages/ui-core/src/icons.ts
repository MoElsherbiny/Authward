/**
 * The eye icons on the password field's show and hide button, as SVG path data on a
 * 24 by 24 grid, drawn with a 2px round stroke. Every kit draws the same shapes.
 */
export const passwordIcons: {
  readonly show: readonly string[]
  readonly hide: readonly string[]
} = {
  show: [
    'M2.06 12.35a1 1 0 0 1 0-.7C3.42 8.35 7.4 5 12 5s8.58 3.35 9.94 6.65a1 1 0 0 1 0 .7C20.58 15.65 16.6 19 12 19s-8.58-3.35-9.94-6.65',
    'M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6',
  ],
  hide: [
    'M10.73 5.08A10.4 10.4 0 0 1 12 5c4.6 0 8.58 3.35 9.94 6.65a1 1 0 0 1 0 .7 10.8 10.8 0 0 1-1.44 2.49',
    'M14.08 14.16a3 3 0 0 1-4.24-4.24',
    'M17.48 17.5A10.7 10.7 0 0 1 12 19c-4.6 0-8.58-3.35-9.94-6.65a1 1 0 0 1 0-.7 10.8 10.8 0 0 1 4.45-5.14',
    'M2 2l20 20',
  ],
}
