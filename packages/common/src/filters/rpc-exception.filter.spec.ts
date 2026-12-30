import { ArgumentsHost, HttpException, HttpStatus } from '@nestjs/common';
import { ExceptionsFilter } from './rpc-exception.filter';
import { RpcException } from '@nestjs/microservices';
import { firstValueFrom } from 'rxjs';

function createHttpHost(json = jest.fn(), status = jest.fn().mockReturnValue({ json })) {
  const response = { status, json };
  return {
    host: {
      getType: () => 'http',
      switchToHttp: () => ({ getResponse: () => response }),
    } as unknown as ArgumentsHost,
    status,
    json,
  };
}

function createRpcHost(): ArgumentsHost {
  return {
    getType: () => 'rpc',
  } as unknown as ArgumentsHost;
}

describe('ExceptionsFilter (Suite 4)', () => {
  let filter: ExceptionsFilter;

  beforeEach(() => {
    filter = new ExceptionsFilter();
  });

  it('TC-COM-12: should rethrow existing RpcException intact', async () => {
    const originalException = new RpcException('Custom RPC Error');
    const observable = filter.catch(originalException, createRpcHost());

    await expect(firstValueFrom(observable)).rejects.toBe(originalException);
  });

  it('TC-COM-13: should wrap standard Error into RpcException with statusCode 500 and message', async () => {
    const standardError = new Error('Database connection lost');
    const observable = filter.catch(standardError, createRpcHost());

    try {
      await firstValueFrom(observable);
      fail('Expected observable to throw');
    } catch (err: any) {
      expect(err).toBeInstanceOf(RpcException);
      const errorResponse = err.getError();
      expect(errorResponse).toEqual({
        statusCode: 500,
        message: 'Database connection lost',
      });
    }
  });

  it('TC-COM-14: should wrap unknown non-Error string or object into generic 500 RpcException', async () => {
    const unknownError = 'Fatal string error';
    const observable = filter.catch(unknownError, createRpcHost());

    try {
      await firstValueFrom(observable);
      fail('Expected observable to throw');
    } catch (err: any) {
      expect(err).toBeInstanceOf(RpcException);
      const errorResponse = err.getError();
      expect(errorResponse).toEqual({
        statusCode: 500,
        message: 'Internal server error',
      });
    }
  });

  it('should wrap unknown object (non Error) into generic 500 RpcException', async () => {
    const randomObj = { code: 999 };
    const observable = filter.catch(randomObj, createRpcHost());

    try {
      await firstValueFrom(observable);
      fail('Expected observable to throw');
    } catch (err: any) {
      expect(err).toBeInstanceOf(RpcException);
      const errorResponse = err.getError();
      expect(errorResponse).toEqual({
        statusCode: 500,
        message: 'Internal server error',
      });
    }
  });

  it('should convert HttpException with string body to RpcException in RPC context', async () => {
    const exception = new HttpException('Forbidden resource', HttpStatus.FORBIDDEN);
    const observable = filter.catch(exception, createRpcHost());

    await expect(firstValueFrom(observable)).rejects.toThrow(RpcException);
    try {
      await firstValueFrom(filter.catch(exception, createRpcHost()));
    } catch (err: any) {
      expect(err.getError()).toEqual({
        statusCode: HttpStatus.FORBIDDEN,
        message: 'Forbidden resource',
      });
    }
  });

  it('should convert HttpException with object body to RpcException in RPC context', async () => {
    const exception = new HttpException(
      { statusCode: 400, message: ['field is required'] },
      HttpStatus.BAD_REQUEST,
    );
    try {
      await firstValueFrom(filter.catch(exception, createRpcHost()));
      fail('Expected observable to throw');
    } catch (err: any) {
      expect(err.getError()).toEqual({
        statusCode: HttpStatus.BAD_REQUEST,
        message: ['field is required'],
      });
    }
  });

  it('should fallback to exception.message when HttpException object body has no message', async () => {
    const exception = new HttpException({ error: 'Custom' }, HttpStatus.CONFLICT);
    try {
      await firstValueFrom(filter.catch(exception, createRpcHost()));
      fail('Expected observable to throw');
    } catch (err: any) {
      expect(err.getError()).toEqual({
        statusCode: HttpStatus.CONFLICT,
        message: exception.message,
      });
    }
  });

  it('should write HttpException with string body in HTTP context', () => {
    const { host, status, json } = createHttpHost();
    filter.catch(new HttpException('Not found', HttpStatus.NOT_FOUND), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);
    expect(json).toHaveBeenCalledWith({
      statusCode: HttpStatus.NOT_FOUND,
      message: 'Not found',
    });
  });

  it('should write HttpException with object body as-is in HTTP context', () => {
    const { host, status, json } = createHttpHost();
    const body = { statusCode: 422, message: 'Invalid input', errors: ['x'] };
    filter.catch(new HttpException(body, HttpStatus.UNPROCESSABLE_ENTITY), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.UNPROCESSABLE_ENTITY);
    expect(json).toHaveBeenCalledWith(body);
  });

  it('should write 500 JSON for Error in HTTP context', () => {
    const { host, status, json } = createHttpHost();
    filter.catch(new Error('Boom'), host);

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({ statusCode: 500, message: 'Boom' });
  });

  it('should write generic 500 JSON for non-Error in HTTP context', () => {
    const { host, status, json } = createHttpHost();
    filter.catch(12345, host);

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({
      statusCode: 500,
      message: 'Internal server error',
    });
  });
});

