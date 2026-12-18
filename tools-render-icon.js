const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const root = __dirname;
const svgPath = path.join(root, 'assets', 'icon.svg');
const pngPath = path.join(root, 'assets', 'icon.png');

sharp(fs.readFileSync(svgPath))
  .png()
  .toFile(pngPath)
  .then(async () => {
    const meta = await sharp(pngPath).metadata();
    console.log(`${meta.width}x${meta.height} ${meta.format}`);
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
