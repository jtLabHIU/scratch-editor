/**
 * @file IO Device to jtS3Helper for Scratch3
 *      helper.js
 * @module scratch-vm/src/io/helper
 * @version 1.10.261202a
 * @author TANAHASHI, Jiro <jt@do-johodai.ac.jp>
 * @license MIT (see 'LICENSE' file)
 * @copyright (C) 2019-2026 jtLab, Hokkaido Information University
 */

const dispatch = require('../dispatch/central-dispatch');
const Variable = require('../engine/variable');
const JSONRPC = require('../util/jsonrpc');
const log = require('../util/log');

const LOCATION = { port:5963, endpoint:'jtS3H' };

class Helper extends JSONRPC{
    constructor(runtime){
        super(runtime);

        this._comm = {};
        this._comm.host = 'localhost';
        this._comm.port = 8888;
        this._comm.endpoint = 'api';
        this._comm.sock = null;
        this._comm.id = 0;
        this._lastConnectionURL = null;
        this._connecting = null;
        this._finishConnection = null;

        this._watchdogTerminater = false;
        this._responseBuffer = [];

        this._meshSensors = {};

        this.open(LOCATION);
    }

    /**
     * is open
     * @returns {boolean} true if connection has been established with jtS3Helper 
     */
    isOpen(){
        return Boolean(this._comm.sock && this._comm.sock.readyState === WebSocket.OPEN);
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
            const interval = setInterval(() => {
                if (this.isOpen()) {
                    clearInterval(interval);
                    clearTimeout(timeout);
                    log.log('helper WebSock connection:', this._lastConnectionURL);
                    resolve(true);
                }
            }, 10);
            const timeout = setTimeout(() => {
                clearInterval(interval);
                const connected = this.isOpen();
                if (!connected) log.warn('helper WebSocket did not connect within five seconds:', this._lastConnectionURL);
                log.log('helper WebSock connection:', this._lastConnectionURL);
                resolve(connected);
            }, 5000);
        });
    }

    /**
     * open helper WebSocket
     * @param {object} param 
     * @returns {Promise} - returns true if successed
     */
    open(param){
        if(this.isOpen()){
            return Promise.resolve(true);
        }
        if(this._connecting){
            return this._connecting;
        }
        if(param){
            for(const key of ['host', 'port', 'endpoint']){
                if(Object.prototype.hasOwnProperty.call(param, key)){
                    this._comm[key] = param[key];
                }
            }
        }

        const url = `ws://${this._comm.host}:${this._comm.port}/${this._comm.endpoint}`;
        this._lastConnectionURL = url;
        let socket;
        try{
            log.log('helper attempt to connect', url);
            socket = new WebSocket(url);
            this._lastConnectionURL = socket.url;
        }catch(exception){
            log.error('unable to open WebSocket for helper:', url, exception);
            return Promise.resolve(false);
        }
        this._comm.sock = socket;
        this._connecting = new Promise(resolve => {
            const timer = setTimeout(() => {
                log.error('helper WebSocket connection timed out:', url);
                this.close();
            }, 5000);
            this._finishConnection = result => {
                clearTimeout(timer);
                this._finishConnection = null;
                this._connecting = null;
                resolve(result);
            };
            socket.addEventListener('open', () => {
                if(this._comm.sock !== socket || !this._finishConnection) return;
                log.log('helper WebSocket connected:', url);
                this._finishConnection(true);
            });
            socket.addEventListener('close', () => {
                if(this._comm.sock !== socket) return;
                this._comm.sock = null;
                if(this._finishConnection){
                    log.error('helper WebSocket closed before connecting:', url);
                    this._finishConnection(false);
                }else{
                    log.log('helper WebSocket closed:', url);
                }
            });
            socket.addEventListener('error', event => {
                if(this._comm.sock !== socket) return;
                log.error('helper WebSocket error:', url, event);
                if(this._finishConnection) this.close();
            });
            socket.addEventListener('message', event => {
                if(this._comm.sock === socket) this._onMessage(event);
            });
        });
        return this._connecting;
    }

    _onMessage(sock){
        //log.log('an message is received from the WebSocket for helper:', this._comm.sock.url);
        const response = JSON.parse(sock.data);
        //log.log(response);
        if(response.commID === -1){
            if(response.message === 'broadcast'){
                log.log('broadcast invoked: ', response.key);
                const broadcastVar = dispatch.services.runtime.getTargetForStage().lookupBroadcastMsg(
                    null, response.key);
                if (broadcastVar) {
                    log.log('broadcast lookup successed');
                    const broadcastOption = response.key;
                    dispatch.services.runtime.startHats('event_whenbroadcastreceived', {
                        BROADCAST_OPTION: broadcastOption
                    });
                }else{
                    log.log('broadcast not found');
                }
            }else if(response.message === 'sensor-update'){
                this._meshSensors[response.key] = response.value;
                log.log(this._meshSensors);
            }
        }else if(response.commID === 0){
            log.log('notify (not implemented yet):', response);
        }else{
            //log.log('mesh: ', response.message);
            this._responseBuffer.push(response);
        }
    }

    get responseBuffer(){
        return this._responseBuffer;
    }

    get meshSensors(){
        return this._meshSensors;
    }

    getResponse(commID){
        let result = null;
        let idx = 0;
        let len = this._responseBuffer.length;
        if(len){
            result = [];
            while(idx < len){
                if(this._responseBuffer[idx].commID === commID){
                    result.push(this._responseBuffer[idx]);
                    this._responseBuffer.splice(idx,1);
                    len--;
                }else{
                    idx++;
                }
            }
        }
        return result;
    }

    getMeshSensorValue(name = null){
        const result = {result: false, message: 'sensor not found', value: null};
        if(name && this._meshSensors.hasOwnProperty(name)){
            result.result = true;
            result.value = this._meshSensors[name];
            result.message = 'sensor-update ' + name + ' ' + result.value;
        }
        return result;
    }

    clearResponseBuffer(){
        this._responseBuffer = [];
        return;
    }

    request(message = 'command', target = 'module', type = 'sync', timeout = null){
        return new Promise( resolve => {
            let result = null;
            let response = null;
            const interval = 5;
            let watchdog = null;
            let timer = timeout;
            if(timeout === null){
                if(type == 'async' || type == 'broadcast' || type == 'status'){
                    timer = 1;
                }else{
                    timer = 10000;
                } 
            }

            const commID = (++this._comm.id);
            const req =  commID + ':' + target + ':' + type + ':' + message;

            const waitPromise = new Promise( resolve => {
                const innerPromise = new Promise( resolve => {
                    if(this._comm.sock.readyState != WebSocket.OPEN){
                        //log.log('request: oops readyState is not WebSocket.OPEN');
                        Promise.resolve(this.close())
                        .then( (result) => {
                            Promise.resolve(this.open(LOCATION))
                            .then( (result) => {
                                //log.log('reconnect maneuver: init()', result);
                                resolve(true);
                            });
                        });
                    }else{
                        resolve(false);
                    }
                }).then( (result) => {
                    //log.log('reconnect maneuver: result', result);
                    log.log('helper request:', req);
                    this._comm.sock.send(req);
                    watchdog = setInterval( () => {
                        response = this.getResponse(commID)
                        if(response && response.length){
                            response = response[0];

                            if(response){
                                resolve(response);
                            }
                            timer = timer - interval;
                            if(timer<0){
                                resolve(false);
                            }
                        }
                    }, interval);
                });
            }).then( (response) => {
                clearInterval(watchdog);
                if(response){
                    log.log('helper response:',response);
                } else {
                    log.log('helper request: response is null');
                }
                resolve(response);
            }).catch( e => {
                log.log('helper request() send rejected:', e);
            });
        }).then( response => {
            return response;
        });
    }

    close(){
        this._watchdogTerminater = true;
        const socket = this._comm.sock;
        this._comm.sock = null;
        if(this._finishConnection) this._finishConnection(false);
        if(socket){
            try{
                socket.close();
            }catch(e){
                log.error('unable to close WebSocket for helper:', e);
            }
        }
    }


    /**
     * has been called from setter on Variable
     * @param {Variable} variable 
     */
    onChangeVariable(variable){
        if(this.isOpen()){
            this.request('sensor-update "' + variable.name + '" "' + variable.value + '"', 'mesh');
        }else{
            log.log('helper: onChangeVariable: unable to connect:', this._lastConnectionURL);
        }
    }

    /**
     * has been called from broadcast[AndWait] on scratch3_event
     * @param {Variable} variable 
     */
    onBroadcast(variable){
        if(this.isOpen()){
            this.request('broadcast "' + variable + '"', 'mesh');
        }else{
            log.log('helper: onBroadCast: unable to connect:', this._lastConnectionURL);
        }
    }
}

module.exports = Helper;