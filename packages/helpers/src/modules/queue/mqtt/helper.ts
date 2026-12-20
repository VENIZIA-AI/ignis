import { HTTP } from '#src/common/constants/http';
import { Redact } from '#src/common/redact';
import { BaseHelper } from '#src/modules/base';
import { getError } from '#src/modules/error/index';
import { ExecutionFrames } from '#src/modules/execution/index';
import { Value } from '@venizia/ignis-inversion';
import mqtt from 'mqtt';
import { QueueHook } from '../common/index.ts';

/** Options for {@link MQTTClientHelper}. `onMessage` is required; `options` go to the `mqtt` client as-is. */
export interface IMQTTClientOptions {
  identifier: string;
  url: string;
  options: mqtt.IClientOptions;
  onConnect?: () => void;
  onDisconnect?: () => void;
  onError?: (error: Error) => void;
  onClose?: (error?: Error) => void;
  onMessage: (opts: { topic: string; message: Buffer }) => void;
}

/** MQTT client that connects to `url` on construction and forwards messages to `onMessage`. */
export class MQTTClientHelper extends BaseHelper {
  private url: string;
  private options: mqtt.IClientOptions;
  private client?: mqtt.MqttClient;

  private onConnect?: () => void;
  private onDisconnect?: () => void;
  private onError?: (error: Error) => void;
  private onClose?: (error?: Error) => void;
  private onMessage: (opts: { topic: string; message: Buffer }) => void;

  constructor(opts: IMQTTClientOptions) {
    super({ scope: MQTTClientHelper.name, identifier: opts.identifier });

    this.url = opts.url;
    this.options = opts.options;

    this.onConnect = opts.onConnect;
    this.onClose = opts.onClose;
    this.onError = opts.onError;
    this.onDisconnect = opts.onDisconnect;
    this.onMessage = opts.onMessage;

    this.configure();
  }

  configure() {
    if (this.client) {
      // Never serialize the client: it holds the resolved IClientOptions, password included.
      this.logger
        .for(this.configure.name)
        .info(
          '[%s] MQTT Client already established | Connected: %s',
          this.identifier,
          this.client.connected,
        );

      return;
    }

    if (Value.isEmpty({ value: this.url })) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: '[configure] Invalid url to configure mqtt client!',
      });
    }

    this.logger
      .for(this.configure.name)
      .info(
        '[%s] Start configuring mqtt client | Url: %s | Options: %j',
        this.identifier,
        Redact.urlCredentials({ url: this.url }),
        Redact.secrets({ value: this.options }),
      );
    this.client = this.createClient({ url: this.url, options: this.options });

    this.client.on('connect', () => {
      QueueHook.invoke({
        logger: this.logger,
        scope: 'onConnect',
        execution: () => {
          return this.onConnect?.();
        },
      });
    });

    this.client.on('disconnect', () => {
      QueueHook.invoke({
        logger: this.logger,
        scope: 'onDisconnect',
        execution: () => {
          return this.onDisconnect?.();
        },
      });
    });

    this.client.on('message', (topic, message) => {
      QueueHook.invoke({
        logger: this.logger,
        scope: 'onMessage',
        execution: () => {
          return ExecutionFrames.root({
            task: () => {
              return this.onMessage?.({ topic, message });
            },
          });
        },
      });
    });

    this.client.on('error', (error) => {
      QueueHook.invoke({
        logger: this.logger,
        scope: 'onError',
        execution: () => {
          return this.onError?.(error);
        },
      });
    });

    this.client.on('close', (error?: Error) => {
      QueueHook.invoke({
        logger: this.logger,
        scope: 'onClose',
        execution: () => {
          return this.onClose?.(error);
        },
      });
    });
  }

  /** Client factory seam - overridden in tests to run the helper without a broker. */
  protected createClient(opts: { url: string; options: mqtt.IClientOptions }): mqtt.MqttClient {
    return mqtt.connect(opts.url, opts.options);
  }

  getClient() {
    return this.client;
  }

  /** Tear the client down - without it the mqtt client, and its reconnect timer, outlives the helper forever. Resolves once the driver reports the connection ended; safe to call more than once. */
  close(opts?: { isForce?: boolean }): Promise<void> {
    const client = this.client;
    this.client = undefined;

    if (!client) {
      return Promise.resolve();
    }

    const isForce = opts?.isForce ?? false;

    return new Promise<void>((resolve) => {
      client.end(isForce, undefined, () => {
        this.logger.for(this.close.name).info('[%s] MQTT Client closed!', this.identifier);
        resolve();
      });
    });
  }

  subscribe(opts: { topics: Array<string> }) {
    const client = this.client;

    return new Promise((resolve, reject) => {
      if (!client?.connected) {
        return reject(
          getError({
            statusCode: HTTP.ResultCodes.RS_4.BadRequest,
            message: `[subscribe][${this.identifier}] MQTT Client is not available to subscribe topic!`,
          }),
        );
      }

      const { topics } = opts;
      client.subscribe(topics, (error) => {
        if (error) {
          return reject(error);
        }

        resolve(topics);
      });
    });
  }

  publish(opts: { topic: string; message: string | Buffer }) {
    const client = this.client;

    return new Promise((resolve, reject) => {
      if (!client?.connected) {
        return reject(
          getError({
            statusCode: HTTP.ResultCodes.RS_4.BadRequest,
            message: `[publish][${this.identifier}] MQTT Client is not available to publish message!`,
          }),
        );
      }

      const { topic, message } = opts;
      client.publish(topic, message, (error) => {
        if (error) {
          return reject(error);
        }

        resolve({ topic, message });
      });
    });
  }
}
