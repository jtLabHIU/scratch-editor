/**
 * @file IO Device to jtS3Helper for Scratch3
 *      helper.js
 * @module scratch-vm/src/io/helper
 * @version 1.11.0+261227a
 * @author TANAHASHI, Jiro <jt@do-johodai.ac.jp>
 * @license MIT
 * @copyright (C) 2019-2026 jtLab, Hokkaido Information University
 */

const Variable = require('../engine/variable');
const JSONRPC = require('../util/jsonrpc');
const log = require('../util/log');

const LOCATION = {port: 5963, endpoint: 'jtS3H'};

/**
 * whether jtS3H on this computer accepts this page: it refuses the pages of web sites, and a browser
 * may even ask the user to allow such a page to reach the local network. This is the same rule as
 * that of jtS3H (isLocalOrigin in jtWebSockRepeater.js).
 * @returns {boolean} - true for Scratch Desktop, an editor on localhost, or outside of a browser
 */
const isLocalPage = () => {
    const location = globalThis.location;
    return !location || location.protocol === 'file:' ||
        ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
};

/**
 * quote a name or a value of a Mesh message (Remote Sensors Protocol)
 * @param {string|number|boolean} token - the name or the value
 * @returns {string} - the token in quotes, with `""` for a quote in it
 */
const quoteMeshToken = token => `"${String(token).replace(/"/g, '""')}"`;

/**
 * hide the password of the Tello Wi-Fi commands `wifi <SSID> <password>` and
 * `ap <SSID> <password>` for logs; the request sent to s3h is not changed
 * @param {string} command - a command to s3h
 * @returns {string} - the command with `***` for the password
 */
const maskSecrets = command => String(command).replace(/^(\s*(?:wifi|ap)\s+\S+\s+)\S[\s\S]*$/, '$1***');

class Helper extends JSONRPC{
    constructor (runtime){
        super(runtime);

        // the runtime owning this helper, where broadcasts from Mesh start scripts
        this._runtime = runtime;

        this._comm = {};
        this._comm.host = 'localhost';
        this._comm.port = 8888;
        this._comm.endpoint = 'api';
        this._comm.sock = null;
        this._comm.id = 0;
        this._lastConnectionURL = null;
        this._connecting = null;
        this._finishConnection = null;
        this._reconnectEnabled = true;
        this._reconnectTimer = null;
        this._connectionGeneration = 0;

        this._watchdogTerminater = false;
        this._responseBuffer = [];
        // commIDs of the requests still waiting for a response
        this._pendingRequests = new Set();

        this._meshSensors = {};
        // whether this client hosts or has joined Mesh: variables and broadcasts are sent only then
        this._meshActive = false;
        // notifications that already logged being unable to send while disconnected
        this._unsentLogged = new Set();

        this.open(LOCATION);
    }

    /**
     * is open
     * @returns {boolean} true if connection has been established with jtS3Helper
     */
    isOpen (){
        return Boolean(this._comm.sock && this._comm.sock.readyState === WebSocket.OPEN);
    }

    get connectionGeneration (){
        return this._connectionGeneration;
    }

    /**
     * Wait for a helper WebSocket to become open without initiating a connection.
     * @returns {Promise<boolean>} true if connected within five seconds.
     */
    waitReadyState () {
        if (this.isOpen()) {
            log.log('helper WebSock connection:', this._lastConnectionURL);
            return Promise.resolve(true);
        }

        return new Promise(resolve => {
            let interval = null;
            const timeout = setTimeout(() => {
                clearInterval(interval);
                const connected = this.isOpen();
                if (!connected) {
                    log.warn('helper WebSocket did not connect within five seconds:', this._lastConnectionURL);
                }
                log.log('helper WebSock connection:', this._lastConnectionURL);
                resolve(connected);
            }, 5000);
            interval = setInterval(() => {
                if (this.isOpen()) {
                    clearInterval(interval);
                    clearTimeout(timeout);
                    log.log('helper WebSock connection:', this._lastConnectionURL);
                    resolve(true);
                }
            }, 10);
        });
    }

    /**
     * open helper WebSocket
     * @param {object} param - connection settings: host, port and endpoint
     * @returns {Promise} - returns true if successed; always false on a page of a web site
     */
    open (param){
        if (!isLocalPage()){
            log.log('helper does not connect to jtS3H from a web site:', globalThis.location.hostname);
            return Promise.resolve(false);
        }
        this._reconnectEnabled = true;
        clearTimeout(this._reconnectTimer);
        this._reconnectTimer = null;
        if (this.isOpen()){
            return Promise.resolve(true);
        }
        if (this._connecting){
            return this._connecting;
        }
        if (param){
            for (const key of ['host', 'port', 'endpoint']){
                if (Object.prototype.hasOwnProperty.call(param, key)){
                    this._comm[key] = param[key];
                }
            }
        }

        const url = `ws://${this._comm.host}:${this._comm.port}/${this._comm.endpoint}`;
        this._lastConnectionURL = url;
        let socket;
        try {
            log.log('helper attempt to connect', url);
            socket = new WebSocket(url);
            this._lastConnectionURL = socket.url;
        } catch (exception){
            log.error('unable to open WebSocket for helper:', url, exception);
            this._scheduleReconnect();
            return Promise.resolve(false);
        }
        this._comm.sock = socket;
        this._connecting = new Promise(resolve => {
            const timer = setTimeout(() => {
                log.error('helper WebSocket connection timed out:', url);
                this._disconnect(socket);
                this._scheduleReconnect();
            }, 5000);
            this._finishConnection = result => {
                clearTimeout(timer);
                this._finishConnection = null;
                this._connecting = null;
                resolve(result);
            };
            socket.addEventListener('open', () => {
                if (this._comm.sock !== socket || !this._finishConnection) return;
                log.log('helper WebSocket connected:', url);
                this._unsentLogged.clear();
                this._finishConnection(true);
            });
            socket.addEventListener('close', () => {
                if (this._comm.sock !== socket) return;
                this._comm.sock = null;
                this._connectionGeneration++;
                this._meshSensors = {};
                this._meshActive = false;
                if (this._finishConnection){
                    log.error('helper WebSocket closed before connecting:', url);
                    this._finishConnection(false);
                } else {
                    log.log('helper WebSocket closed:', url);
                }
                this._scheduleReconnect();
            });
            socket.addEventListener('error', event => {
                if (this._comm.sock !== socket) return;
                log.error('helper WebSocket error:', url, event);
                if (this._finishConnection){
                    this._disconnect(socket);
                    this._scheduleReconnect();
                }
            });
            socket.addEventListener('message', event => {
                if (this._comm.sock === socket) this._onMessage(event);
            });
        });
        return this._connecting;
    }

    _scheduleReconnect (){
        if (!this._reconnectEnabled || this._reconnectTimer !== null) return;
        this._reconnectTimer = setTimeout(() => {
            this._reconnectTimer = null;
            if (this._reconnectEnabled) this.open();
        }, 1000);
        if (this._reconnectTimer && typeof this._reconnectTimer.unref === 'function'){
            this._reconnectTimer.unref();
        }
    }

    _disconnect (socket){
        if (this._comm.sock !== socket) return;
        this._comm.sock = null;
        if (socket){
            this._connectionGeneration++;
            this._meshSensors = {};
            this._meshActive = false;
        }
        if (this._finishConnection) this._finishConnection(false);
        if (socket){
            try {
                socket.close();
            } catch (e){
                log.error('unable to close WebSocket for helper:', e);
            }
        }
    }

    _onMessage (sock){
        // log.log('an message is received from the WebSocket for helper:', this._comm.sock.url);
        let response = null;
        try {
            response = JSON.parse(sock.data);
        } catch (e){
            log.warn('helper ignored a message that is not JSON:', sock.data, e.message);
            return;
        }
        if (!response || typeof response !== 'object'){
            log.warn('helper ignored a message that is not an object:', sock.data);
            return;
        }
        // log.log(response);
        if (response.commID === -1){
            if (response.message === 'broadcast'){
                this._receiveBroadcast(response.key);
            } else if (response.message === 'sensor-update'){
                this._meshSensors[response.key] = response.value;
            }
        } else if (response.commID === 0){
            log.log('notify (not implemented yet):', response);
        } else if (this._pendingRequests.has(response.commID)){
            // log.log('mesh: ', response.message);
            this._responseBuffer.push(response);
        } else {
            // a late response after the deadline, or another response to an answered request
            log.log('helper ignored a response to no waiting request:', response);
        }
    }

    /**
     * start the scripts of the owning runtime that receive a broadcast from Mesh
     * @param {string} name - the name of the broadcast message
     */
    _receiveBroadcast (name){
        log.log('broadcast invoked: ', name);
        const runtime = this._runtime;
        const stage = runtime && typeof runtime.getTargetForStage === 'function' ?
            runtime.getTargetForStage() : null;
        if (!stage){
            log.log('broadcast ignored without a stage:', name);
            return;
        }
        if (!stage.lookupBroadcastMsg(null, name)){
            log.log('broadcast not found:', name);
            return;
        }
        runtime.startHats('event_whenbroadcastreceived', {
            BROADCAST_OPTION: name
        });
    }

    get responseBuffer (){
        return this._responseBuffer;
    }

    get meshSensors (){
        return this._meshSensors;
    }

    getResponse (commID){
        let result = null;
        let idx = 0;
        let len = this._responseBuffer.length;
        if (len){
            result = [];
            while (idx < len){
                if (this._responseBuffer[idx].commID === commID){
                    result.push(this._responseBuffer[idx]);
                    this._responseBuffer.splice(idx, 1);
                    len--;
                } else {
                    idx++;
                }
            }
        }
        return result;
    }

    getMeshSensorValue (name = null){
        const result = {result: false, message: 'sensor not found', value: null};
        if (name && Object.prototype.hasOwnProperty.call(this._meshSensors, name)){
            result.result = true;
            result.value = this._meshSensors[name];
            result.message = `sensor-update ${name} ${result.value}`;
        }
        return result;
    }

    clearResponseBuffer (){
        this._responseBuffer = [];
        return;
    }

    request (message = 'command', target = 'module', type = 'sync', timeout = null){
        const socket = this._comm.sock;
        if (!this.isOpen()){
            log.warn('helper request failed: WebSocket is not connected:', this._lastConnectionURL);
            return Promise.resolve(false);
        }
        const commID = (++this._comm.id);
        const req = `${commID}:${target}:${type}:${message}`;
        // the request for logs, without a Wi-Fi password
        const logReq = `${commID}:${target}:${type}:${maskSecrets(message)}`;
        let limit = timeout;
        if (limit === null){
            if (type === 'async' || type === 'broadcast'){
                // s3h replies right after sending, so this takes milliseconds
                // and returns whether the command was sent.
                limit = 1000;
            } else if (type === 'status'){
                limit = 1000;
            } else if (target === 'microbit'){
                // s3h gives up a Bluetooth operation after 10 seconds and replies the reason.
                limit = 15000;
            } else {
                // s3h waits for Tello for up to 30 seconds. Giving up earlier than that would
                // start the next block while Tello is still moving.
                limit = (target === 'tello' || target === 'module') ? 40000 : 10000;
            }
        }
        log.log('helper request:', logReq);
        this._pendingRequests.add(commID);
        try {
            socket.send(req);
        } catch (e){
            this._pendingRequests.delete(commID);
            log.error('helper request could not be sent:', logReq, e);
            return Promise.resolve(false);
        }
        return new Promise(resolve => {
            const deadline = Date.now() + limit;
            const watchdog = setInterval(() => {
                const responses = this.getResponse(commID);
                if (responses && responses.length){
                    clearInterval(watchdog);
                    this._pendingRequests.delete(commID);
                    log.log('helper response:', responses[0]);
                    resolve(responses[0]);
                } else if (this._comm.sock !== socket || socket.readyState !== WebSocket.OPEN ||
                    Date.now() >= deadline){
                    clearInterval(watchdog);
                    this._pendingRequests.delete(commID);
                    log.warn('helper request timed out or disconnected:', logReq);
                    resolve(false);
                }
            }, 5);
        });
    }

    close (){
        this._watchdogTerminater = true;
        this._reconnectEnabled = false;
        clearTimeout(this._reconnectTimer);
        this._reconnectTimer = null;
        this._disconnect(this._comm.sock);
    }


    /**
     * log once per connection that a notification is not sent, since a project may change variables every frame
     * @param {string} name - the name of the notification
     */
    _logUnsent (name){
        if (this._unsentLogged.has(name)) return;
        this._unsentLogged.add(name);
        log.log(`helper: ${name}: unable to connect:`, this._lastConnectionURL);
    }

    /**
     * whether this client hosts or has joined Mesh; reset when the helper connection is lost
     * @type {boolean}
     */
    get meshActive (){
        return this._meshActive;
    }

    /**
     * set by the jtMesh extension when it starts hosting or joins Mesh, and when it stops
     * @param {boolean} active - whether this client hosts or has joined Mesh
     */
    setMeshActive (active){
        this._meshActive = Boolean(active);
    }

    /**
     * has been called from setter on Variable; sent only while Mesh is active
     * @param {Variable} variable - the variable whose value has changed
     */
    onChangeVariable (variable){
        if (!this._meshActive) return;
        if (this.isOpen()){
            this.request(`sensor-update ${quoteMeshToken(variable.name)} ${quoteMeshToken(variable.value)}`, 'mesh');
        } else {
            this._logUnsent('onChangeVariable');
        }
    }

    /**
     * has been called from broadcast[AndWait] on scratch3_event; sent only while Mesh is active
     * @param {string} variable - the name of the broadcast message
     */
    onBroadcast (variable){
        if (!this._meshActive) return;
        if (this.isOpen()){
            this.request(`broadcast ${quoteMeshToken(variable)}`, 'mesh');
        } else {
            this._logUnsent('onBroadCast');
        }
    }
}

module.exports = Helper;
