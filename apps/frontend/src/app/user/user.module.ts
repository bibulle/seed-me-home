import { NgModule } from '@angular/core';
import { NotificationModule } from '../notification/notification.service';
import { JwtHelperServiceService } from './user.service';
import { UserComponent } from './user.component';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatMenuModule } from '@angular/material/menu';

@NgModule({
  declarations: [UserComponent],
  exports: [UserComponent],
  imports: [TranslateModule, NotificationModule, CommonModule, MatButtonModule, MatIconModule, MatMenuModule],
  providers: [JwtHelperServiceService],
})
export class UserModule {}
