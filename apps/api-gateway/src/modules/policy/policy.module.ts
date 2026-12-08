import { Module } from "@nestjs/common";
import { UserModule } from "../users/users.module";
import { PolicyController } from "./policy.controller";
import { PolicyService } from "./policy.service";

@Module({
  imports: [UserModule],
  controllers: [PolicyController],
  providers: [PolicyService],
  exports: [PolicyService],
})
export class PolicyModule {}
