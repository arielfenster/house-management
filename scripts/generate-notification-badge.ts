// Renders scripts/notification-badge.svg to public/notification-badge.png (FB-017). Run after changing the SVG:
//   node scripts/generate-notification-badge.ts
import sharp from 'sharp'

await sharp('scripts/notification-badge.svg', { density: 384 })
  .resize(96, 96)
  .png()
  .toFile('public/notification-badge.png')
