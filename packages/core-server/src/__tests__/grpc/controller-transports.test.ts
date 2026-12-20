import { ControllerTransports } from '@venizia/ignis-kernel';
import { describe, expect, test } from 'bun:test';

describe('ControllerTransports', () => {
  test('should have REST, GRPC and IPC constants', () => {
    expect(ControllerTransports.REST).toBe('rest');
    expect(ControllerTransports.GRPC).toBe('grpc');
    expect(ControllerTransports.IPC).toBe('ipc');
    expect(ControllerTransports.values()).toEqual(['rest', 'grpc', 'ipc']);
  });
});
