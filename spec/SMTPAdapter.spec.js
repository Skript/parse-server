const net = require('net');
const readline = require('readline');
const nodemailer = require('nodemailer');
const SMTPAdapter = require('../lib/Adapters/Email/SMTPAdapter').default;

describe('SMTPAdapter', () => {
  const options = {
    host: '127.0.0.1',
    port: 465,
    auth: { user: 'user', pass: 'pass' },
    from: 'sender@example.com',
  };
  const defaults = {
    dnsTimeout: 1000,
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 30000,
  };

  describe('transport options', () => {
    const timeouts = {
      dnsTimeout: 500,
      connectionTimeout: 2000,
      greetingTimeout: 3000,
      socketTimeout: 4000,
    };

    beforeEach(() => {
      spyOn(nodemailer, 'createTransport');
    });

    it('sets default timeouts', () => {
      const adapter = new SMTPAdapter(options);
      expect(adapter.from).toBe(options.from);
      expect(nodemailer.createTransport).toHaveBeenCalledWith({
        host: options.host,
        port: options.port,
        secure: true,
        auth: options.auth,
        ...defaults,
      });
    });

    it('forwards positive integer timeouts', () => {
      new SMTPAdapter({ ...options, ...timeouts, secure: false });
      expect(nodemailer.createTransport).toHaveBeenCalledWith(
        jasmine.objectContaining({ ...timeouts, secure: false })
      );
    });

    it('accepts the maximum signed 32-bit timeout', () => {
      const max = 0x7fffffff;
      Object.keys(defaults).forEach(key => {
        new SMTPAdapter({ ...options, [key]: max });
        expect(nodemailer.createTransport.calls.mostRecent().args[0][key]).toBe(max);
      });
    });

    [0, -5, NaN, 'abc', '100', null, Infinity, 1500.5, 3e9, 0x80000000].forEach(value => {
      it(`falls back independently for invalid timeouts (${value})`, () => {
        Object.keys(defaults).forEach(key => {
          new SMTPAdapter({ ...options, ...timeouts, [key]: value });
          expect(nodemailer.createTransport.calls.mostRecent().args[0]).toEqual(
            jasmine.objectContaining({ ...timeouts, [key]: defaults[key] })
          );
        });
      });
    });
  });

  describe('SMTP timeouts', () => {
    const timeout = 250;

    async function expectTimeout(key, message, onConnect) {
      let client;
      const server = net.createServer(socket => {
        client = socket;
        // Bound the test even if the adapter ignores the configured timeout.
        socket.setTimeout(1500, () => socket.destroy());
        if (onConnect) {
          onConnect(socket);
        }
      });
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, options.host, resolve);
      });
      try {
        const adapter = new SMTPAdapter({
          ...options,
          port: server.address().port,
          secure: key === 'connectionTimeout',
          [key]: timeout,
        });
        const start = Date.now();
        await expectAsync(
          adapter.sendMail({ to: 'recipient@example.com', text: 'test' })
        ).toBeRejectedWith(
          jasmine.objectContaining({ code: 'ETIMEDOUT', command: 'CONN', message })
        );
        const elapsed = Date.now() - start;
        expect(client).toBeDefined();
        expect(elapsed).toBeGreaterThanOrEqual(timeout - 10);
        expect(elapsed).toBeLessThan(timeout + 500);
      } finally {
        if (client) {
          client.destroy();
        }
        await new Promise(resolve => server.close(resolve));
      }
    }

    it('applies connectionTimeout when the TLS handshake stalls', async () => {
      let receivedHello = false;
      await expectTimeout('connectionTimeout', 'Connection timeout', socket => {
        socket.once('data', () => {
          receivedHello = true;
        });
      });
      expect(receivedHello).toBe(true);
    });

    it('applies greetingTimeout when the server omits the 220 greeting', async () => {
      await expectTimeout('greetingTimeout', 'Greeting never received');
    });

    it('applies socketTimeout when the server stops responding after DATA', async () => {
      let receivedData = false;
      await expectTimeout('socketTimeout', 'Timeout', socket => {
        socket.write('220 localhost\r\n');
        readline.createInterface({ input: socket }).on('line', line => {
          if (line === 'DATA') {
            receivedData = true;
          } else {
            socket.write('250 OK\r\n');
          }
        });
      });
      expect(receivedData).toBe(true);
    });
  });
});
