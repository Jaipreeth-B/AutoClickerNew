// Leaves out engine files for 3D graphics, which the app turns off. Runs after packing, before the files are compressed.
const { rmSync, existsSync } = require('node:fs')
const { join } = require('node:path')

const UNUSED = {
  win32: ['dxcompiler.dll', 'dxil.dll', 'vk_swiftshader.dll', 'vk_swiftshader_icd.json', 'vulkan-1.dll'],
  linux: ['libvk_swiftshader.so', 'vk_swiftshader_icd.json', 'libvulkan.so.1']
}

exports.default = async ({ appOutDir, electronPlatformName }) => {
  for (const name of UNUSED[electronPlatformName] ?? []) {
    const file = join(appOutDir, name)
    if (existsSync(file)) rmSync(file)
  }
}
