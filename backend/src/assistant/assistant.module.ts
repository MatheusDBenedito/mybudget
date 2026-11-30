import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AccountsModule } from '../accounts/accounts.module';
import { TransactionsModule } from '../transactions/transactions.module';
import { CardTransactionsModule } from '../card-transactions/card-transactions.module';
import { CashFlowModule } from '../cash-flow/cash-flow.module';
import { InvestmentsModule } from '../investments/investments.module';
import { FinancingsModule } from '../financings/financings.module';
import { AssistantController } from './assistant.controller';
import { AssistantService } from './assistant.service';

@Module({
    imports: [
        PrismaModule,
        AccountsModule,
        TransactionsModule,
        CardTransactionsModule,
        CashFlowModule,
        InvestmentsModule,
        FinancingsModule,
    ],
    controllers: [AssistantController],
    providers: [AssistantService],
})
export class AssistantModule {}
