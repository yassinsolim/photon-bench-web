# Photon Bench

An optical bench in the browser. Shine light through prisms, lenses and mirrors, watch white light come apart into colours, and solve eight laser puzzles.

**Open it: https://yassinsolim.github.io/photon-bench-web/**

![White light split by a prism, gathered by a lens and merged back into white by a second prism](docs/screenshot.png)

## Demos

| Demo | What it shows |
| --- | --- |
| Newton's rainbow prisms | A prism splits white light, and a lens and a second prism merge it back to white |
| Lens caustic and colour fringes | Blue focuses closer to a thick flint lens than red, and rim rays closer than central ones |
| Parabolic Cassegrain telescope | Parallel light folded by two curved mirrors to a focus behind the big one |
| Total reflection light guide | 12 bounces along curved glass with no loss through the walls |
| Mach-Zehnder beam splitters | One beam divided over two arms and mixed again |
| Blank bench | Build your own from 16 sources, glass shapes, mirrors, filters, stops and sensors |

## Puzzles

Each level fixes the laser and the sensors and gives you a few parts. Light every sensor in its own colour to open the next level. Hints are optional, and solved levels are remembered in your browser.

## Controls

| Action | How |
| --- | --- |
| Add a part | Click it in the list, or drag it onto the bench |
| Move | Drag, or arrow keys |
| Turn | Drag the white knob, or `[` and `]`. Hold `Shift` for steps of 5° |
| Resize | Scroll over the selected part |
| Read a ray | Point at a beam or a surface |
| Duplicate, delete | `Ctrl+D`, `Delete` |
| Undo, redo | `Ctrl+Z`, `Ctrl+Y` |
| Fit the view | `F` |

**Copy link** puts the whole bench in the address. **Export PNG** saves the current view.

## The physics

- White light is 32 wavelengths from 380 to 740 nm, each traced on its own.
- Glass follows Cauchy's equation, n = A + B/λ², fitted to the catalogue index and Abbe number of BK7 crown, SF11 flint, diamond and water.
- Every glass surface splits a ray by Snell's law and the exact Fresnel equations for unpolarized light. Past the critical angle all of it reflects.
- A ray is followed for up to 16 surfaces, and dropped below 0.1% of its starting power.
- Lens faces are true circular arcs, so focus errors and colour fringes come from the geometry.
- Colours come from the CIE 1931 observer. Light is added in linear floating point before tone mapping, so red, green and blue beams cross to white.

Limits: light travels as rays, so there is no interference, diffraction or polarization. Glass absorbs nothing. Diamond bends light so strongly that a beam cannot cross two faces of a 60° prism, which is why Newton's demo uses flint.

## Development

Needs Node 24 and a browser with WebGL2.

```sh
npm ci
npm run dev
npm test
npx playwright install chromium
npm run build && npm run test:e2e        # browser tests against dist/
```

Set `BASE_URL=https://yassinsolim.github.io/photon-bench-web/` to run the browser tests on the live site. The 60 FPS test is skipped when `CI` is set, because shared runners have no graphics card.

## License

[MIT](LICENSE). The typeface is IBM Plex Sans Condensed, under the SIL Open Font License.
