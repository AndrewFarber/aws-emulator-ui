// Electron Forge's configuration, for the .deb that people without Nix install
// (nix/aws-emulator-ui-deb.nix builds it; `just build-deb`). The Nix package
// (nix/aws-emulator-ui.nix) doesn't use Forge.
//
// Forge packages the app (package.json, the esbuild output in dist/ and the built
// UI in renderer/) next to Electron's official Linux binary, then makes the .deb
// with electron-installer-debian. It installs to /usr/lib/aws-emulator-ui, with
// /usr/bin/aws-emulator-ui linked to it. aws-emulator isn't in it: the app runs
// whichever one it finds on PATH.

// The Electron zips, fetched by Nix with their hashes: Forge never downloads them.
const electronZipDir = process.env.EMU_UI_ELECTRON_ZIP_DIR
if (!electronZipDir) {
  throw new Error("EMU_UI_ELECTRON_ZIP_DIR is not set: build the .deb with `just build-deb`")
}

// The desktop menu's icon at each size of the freedesktop icon theme: the .deb installs
// them as /usr/share/icons/hicolor/<size>x<size>/apps/aws-emulator-ui.png.
const desktopIconSizes = [16, 24, 32, 48, 64, 128, 256, 512]
const desktopIcons = Object.fromEntries(
  desktopIconSizes.map((size) => [
    `${size}x${size}`,
    `assets/desktop-icons/desktop-icon-${size}.png`,
  ]),
)

// The only files the app needs at runtime. Everything else (src/, test/,
// node_modules/, the configs) stays out of the package.
const packaged = ["/package.json", "/dist", "/renderer"]

/** Whether the packager leaves out a path (relative to src/desktop, such as "/dist/main.cjs"). */
function ignored(path) {
  if (path === "") {
    return false
  }
  return !packaged.some((kept) => path === kept || path.startsWith(`${kept}/`))
}

export default {
  packagerConfig: {
    executableName: "aws-emulator-ui",
    electronZipDir,
    ignore: ignored,
    // No asar archive: the CDK toolkit in dist/node_modules reads files next to its own
    // code, and the deploy worker runs it with Electron as plain Node.
    asar: false,
  },
  makers: [
    {
      name: "@electron-forge/maker-deb",
      config: {
        options: {
          // The package, /usr/lib/<name> and /usr/bin/<name>, and the desktop entry
          // (<name>.desktop), which must equal package.json's name: Electron names the
          // window's WM_CLASS and Wayland app ID after it. deb/postinst names the paths.
          name: "aws-emulator-ui",
          bin: "aws-emulator-ui",
          productName: "AWS Emulator UI",
          genericName: "AWS Emulator console",
          description:
            "Run the AWS Emulator locally, see what it holds, and deploy CDK apps onto it",
          productDescription:
            "AWS Emulator UI starts the AWS Emulator, shows what each service holds, calls any " +
            "operation, and deploys CDK apps onto it. Install aws-emulator separately and " +
            "put it on PATH: AWS Emulator UI runs the one it finds there.",
          maintainer: "Andrew Farber",
          homepage: "https://github.com/AndrewFarber/aws-emulator-ui",
          section: "devel",
          categories: ["Development"],
          icon: desktopIcons,
          scripts: {
            postinst: "deb/postinst",
            postrm: "deb/postrm",
          },
        },
      },
    },
  ],
}
