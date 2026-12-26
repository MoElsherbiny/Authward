// Packages that must move together with a peer for its lowest version to install and run. Each
// entry takes the floors of that package's peers and returns more versions to pin.

const react = (version) => ({
  'react-dom': version,
  '@types/react': `^${version.split('.')[0]}.0.0`,
  '@types/react-dom': `^${version.split('.')[0]}.0.0`,
})

export const COMPANIONS = {
  angular: (floors) => ({
    '@angular/compiler': floors['@angular/core'],
    '@angular/platform-browser': floors['@angular/core'],
  }),
  'angular-ui': (floors) => ({
    '@angular/compiler': floors['@angular/core'],
    '@angular/platform-browser': floors['@angular/core'],
  }),
  client: (floors) => react(floors.react),
  desktop: (floors) => react(floors.react),
  expo: (floors) => react(floors.react),
  'native-ui': (floors) => react(floors.react),
  nestjs: (floors) => ({
    '@nestjs/platform-express': floors['@nestjs/core'],
    '@nestjs/platform-fastify': floors['@nestjs/core'],
  }),
  // The tests cover h3 1 and 2, each under its own name. The floor is a version 1.
  nuxt: (floors) => ({ h3: '^2.1.2', 'h3-v1': `npm:h3@${floors.h3}` }),
  prisma: (floors) => ({ prisma: floors['@prisma/client'] }),
  qwik: (floors) => ({ '@builder.io/qwik': floors['@builder.io/qwik-city'] }),
  'react-ui': (floors) => react(floors.react),
  // Kit 2.0 takes only these versions of its own peers.
  sveltekit: () => ({
    '@sveltejs/vite-plugin-svelte': '^3.0.0',
    svelte: '^4.2.0',
    vite: '^5.4.0',
  }),
  // The router version that TanStack Start 1.133.31 depends on.
  'tanstack-start': () => ({ '@tanstack/react-router': '1.133.28' }),
}
