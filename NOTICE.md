# Notice of modifications

This repository is a modified version of
[scratch-editor](https://github.com/scratchfoundation/scratch-editor) by the Scratch Foundation.
jtLab, Hokkaido Information University, has been modifying it since December 2, 2026 for use with
[jtBrickTiles](https://github.com/jtLabHIU/jtBrickTiles). It is not made, endorsed, or supported by the Scratch Foundation.

The main changes are the jtMesh, jtTello, jtHTTP, micro:bit (jtUART), and micro:bit (GATT) extensions, and the code that
connects them to [jtS3H](https://github.com/jtLabHIU/s3h). The Git history records the date and content of each change.

## License

This repository as a whole is licensed under the GNU Affero General Public License, version 3 only.
See [LICENSE](LICENSE). See [TRADEMARK](TRADEMARK) for the Scratch trademarks.

The following files contain the notice `@license MIT` or `@license MIT (see 'LICENSE' file)`. It refers to the MIT
License below, not to the `LICENSE` files in this repository. jtLab's own code in these files is also available under that license.

- `packages/scratch-gui/src/playground/notice.js`
- `packages/scratch-vm/src/extensions/jtmicrobit/*.js`
- `packages/scratch-vm/src/extensions/scratch3_jthttp/index.js`
- `packages/scratch-vm/src/extensions/scratch3_jtmesh/index.js`
- `packages/scratch-vm/src/extensions/scratch3_jtmicrobit/index.js`
- `packages/scratch-vm/src/extensions/scratch3_jttello/index.js`
- `packages/scratch-vm/src/extensions/scratch3_jtv2microbit/index.js`
- `packages/scratch-vm/src/io/helper.js`

### MIT License

Copyright (c) 2019-2026 jtLab, Hokkaido Information University

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
