import { describe, test, expect } from 'bun:test';
import { ControllerTransports } from '@venizia/ignis-kernel';

describe('ControllerTransports', () => {
  test('should have REST, GRPC and IPC constants', () => {
    expect(ControllerTransports.REST).toBe('rest');
    expect(ControllerTransports.GRPC).toBe('grpc');
    expect(ControllerTransports.IPC).toBe('ipc');
    expect(ControllerTransports.values()).toEqual(['rest', 'grpc', 'ipc']);
  });
});
