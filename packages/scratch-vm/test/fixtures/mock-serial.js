/*
 * A port stand-in with the streams of Web Serial and a micro:bit behind it. The micro:bit runs a
 * command once for each ID, like pxt-jtscratch, and records what it ran.
 */
class MockPort extends EventTarget {
    constructor ({name = 'zetit', program = 'jtScratch-uart 3 V2', vendor = 0x0d28, busy = false} = {}) {
        super();
        Object.assign(this, {name, program, vendor, busy});
        this.connected = true;
        this.readable = null;
        this.writable = null;
        this.opens = 0;
        this.received = [];
        this.ran = [];
        // Return false to lose the reply, or a string to change it.
        this.reply = null;
        this._answered = new Map();
        this._text = '';
    }

    getInfo () {
        return {usbVendorId: this.vendor, usbProductId: 0x0204};
    }

    open (options) {
        if (this.busy || this.readable) return Promise.reject(new Error('Failed to open serial port.'));
        this.options = options;
        this.opens++;
        this._newReadable();
        this.writable = new WritableStream({write: chunk => this._take(new TextDecoder().decode(chunk))});
        return Promise.resolve();
    }

    _newReadable () {
        this.readable = new ReadableStream({
            start: controller => {
                this._controller = controller;
            }
        });
    }

    close () {
        if (!this.readable) return Promise.reject(new Error('The port is already closed.'));
        if (this.readable.locked || this.writable.locked) return Promise.reject(new TypeError('locked'));
        this.readable = this.writable = null;
        return Promise.resolve();
    }

    send (text) {
        this._controller.enqueue(Uint8Array.from(Buffer.from(text, 'latin1')));
    }

    _take (text) {
        const lines = (this._text + text).split('\n');
        this._text = lines.pop();
        for (const line of lines) {
            this.received.push(line);
            const [id, command, ...args] = line.split(' ');
            if (!command || !this.program) continue;
            if (command === 'hi') this._answered.clear();
            if (!this._answered.has(id)) {
                this.ran.push([command, ...args].join(' '));
                this._answered.set(id, this._run(command));
            }
            const value = this.reply ? this.reply(command, line) : true;
            if (value === false) continue;
            this.send(`${id} ${typeof value === 'string' ? value : this._answered.get(id)}\n`);
        }
    }

    _run (command) {
        if (command === 'hi') return this.program;
        if (command === 'dn') return this.name;
        return {tm: '25', ll: '120', tc: '1'}[command] || '';
    }

    // An error such as an overrun: the port offers a new stream.
    glitch () {
        const old = this._controller;
        this._newReadable();
        old.error(new Error('BufferOverrunError'));
    }

    unplug () {
        this.connected = false;
        const old = this._controller;
        this.readable = null;
        old.error(new Error('The device has been lost.'));
        this.dispatchEvent(new Event('disconnect'));
    }
}

const createSerial = ({allowed = [], choice = null} = {}) => {
    const serial = {
        allowed,
        choice,
        requests: [],
        getPorts: () => Promise.resolve([...serial.allowed]),
        requestPort: options => {
            serial.requests.push(options);
            if (serial.choice instanceof Error) return Promise.reject(serial.choice);
            serial.allowed.push(serial.choice);
            return Promise.resolve(serial.choice);
        }
    };
    return serial;
};

module.exports = {MockPort, createSerial};
