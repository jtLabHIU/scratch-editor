/*
 * A micro:bit of Web Bluetooth running the jtBrickTiles micro:bit (jtUART) program. It is as strict as the real
 * ones: one GATT operation at a time, up to 20 bytes in a write, and no check characters.
 */
const named = (name, message = name) => Object.assign(new Error(message), {name});
const later = () => new Promise(resolve => setTimeout(resolve, 0));

class MockCharacteristic extends EventTarget {
    constructor (device) {
        super();
        this._device = device;
        this.value = null;
    }

    startNotifications () {
        return this._device.operate(() => {
            this._device.notifying = true;
        });
    }

    writeValueWithResponse (data) {
        return this._device.operate(() => {
            if (data.length > 20) throw named('NotSupportedError');
            this._device.writes.push(data.length);
            this._device.take(Buffer.from(data).toString('latin1'));
        });
    }
}

class MockMicrobit extends EventTarget {
    constructor ({name = 'zetit', program = 'jtBrickTiles-uart 4 V2', service = true, reachable = true} = {}) {
        super();
        Object.assign(this, {name: `BBC micro:bit [${name}]`, program, service, reachable});
        this.connects = 0;
        this.writes = [];
        this.ran = [];
        this.notifying = false;
        // Lose the link during this many connections.
        this.failures = 0;
        // Each connection waits for this.
        this.gate = null;
        // Return false to give no reply, or a string to change it.
        this.reply = null;
        this._busy = false;
        this._linked = false;
        this._text = '';
        const device = this;
        this.gatt = {
            connected: false,
            connect: async () => {
                device.connects++;
                if (!device.reachable) return new Promise(() => {});
                await later();
                await device.gate;
                device._linked = device.gatt.connected = true;
                return device.gatt;
            },
            disconnect: () => device.disconnect(),
            getPrimaryService: () => device.operate(() => {
                if (device.failures-- > 0) {
                    device.drop();
                    throw named('NetworkError');
                }
                if (!device.service) throw named('NotFoundError');
                device._tx = new MockCharacteristic(device);
                device._rx = new MockCharacteristic(device);
                return {getCharacteristic: uuid => device.operate(() =>
                    (uuid.startsWith('6e400002') ? device._tx : device._rx))};
            })
        };
    }

    async operate (action) {
        if (this._busy) throw named('NetworkError', 'GATT operation already in progress.');
        this._busy = true;
        await later();
        this._busy = false;
        if (!this._linked) throw named('NetworkError', 'GATT Server is disconnected.');
        return action();
    }

    // The link is closed by the page: the notice comes at once.
    disconnect () {
        this._linked = false;
        this.notifying = false;
        this._text = '';
        if (!this.gatt.connected) return;
        this.gatt.connected = false;
        this.dispatchEvent(new Event('gattserverdisconnected'));
    }

    // The link is lost: the operations fail, and the page learns of it a little later.
    drop () {
        this._linked = false;
        setTimeout(() => {
            if (!this._linked) this.disconnect();
        }, 1);
    }

    // Like the program for the V1, send up to 20 bytes at a time.
    send (text) {
        if (!this.notifying) return;
        for (let offset = 0; offset < text.length; offset += 20) {
            const bytes = Uint8Array.from(Buffer.from(text.slice(offset, offset + 20), 'latin1'));
            this._tx.value = new DataView(bytes.buffer);
            this._tx.dispatchEvent(new Event('characteristicvaluechanged'));
        }
    }

    take (text) {
        const lines = (this._text + text).split('\n');
        this._text = lines.pop();
        for (const line of lines) {
            const [id, command, ...args] = line.split(' ');
            this.ran.push([command, ...args].join(' '));
            const value = this.reply ? this.reply(command, line) : true;
            if (value === false || !this.program) continue;
            const result = command === 'hi' ? this.program : ({tm: '25', ll: '120', st: '00 -1'}[command] || '');
            this.send(`${id} ${typeof value === 'string' ? value : result}\n`);
        }
    }
}

const createBluetooth = ({choice = null, on = true} = {}) => {
    const bluetooth = {
        choice,
        requests: [],
        getAvailability: () => Promise.resolve(on),
        requestDevice: options => {
            bluetooth.requests.push(options);
            return bluetooth.choice instanceof Error ? Promise.reject(bluetooth.choice) :
                Promise.resolve(bluetooth.choice);
        }
    };
    return bluetooth;
};

module.exports = {MockMicrobit, createBluetooth, named};
