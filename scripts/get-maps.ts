/** Puts the games' map images in public/maps. They belong to Valve and Riot Games, so they are not kept in this repo. */
import { fileURLToPath } from 'node:url'
import { getMaps } from '../src/games/get-maps'

await getMaps(fileURLToPath(new URL('../public/maps', import.meta.url)), process.argv.includes('--missing'), console.log)
