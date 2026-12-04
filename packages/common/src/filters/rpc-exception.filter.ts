import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from '@nestjs/common';
import { Observable, throwError } from 'rxjs';
import { RpcException } from '@nestjs/microservices';

@Catch()
export class ExceptionsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): any {
    if (host?.getType() === 'http') {
      const ctx = host.switchToHttp();
      const response = ctx.getResponse();

      if (exception instanceof HttpException) {
        const status = exception.getStatus();
        const body = exception.getResponse();
        response
          .status(status)
          .json(
            typeof body === 'string'
              ? { statusCode: status, message: body }
              : body,
          );
        return;
      }

      response.status(500).json({
        statusCode: 500,
        message:
          exception instanceof Error
            ? exception.message
            : 'Internal server error',
      });
      return;
    }

    if (exception instanceof RpcException) {
      return throwError(() => exception);
    }

    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      const body = exception.getResponse();
      const message =
        typeof body === 'string'
          ? body
          : (body as { message?: string | string[] })?.message ??
            exception.message;

      return throwError(
        () =>
          new RpcException({
            statusCode,
            message,
          }),
      );
    }

    if (exception instanceof Error) {
      return throwError(
        () =>
          new RpcException({
            statusCode: 500,
            message: exception.message,
          }),
      );
    }

    return throwError(
      () =>
        new RpcException({
          statusCode: 500,
          message: 'Internal server error',
        }),
    );
  }
}
