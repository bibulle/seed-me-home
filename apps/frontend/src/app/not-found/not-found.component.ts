import { Component, NgModule, ChangeDetectionStrategy } from '@angular/core';

@Component({
    selector: 'seed-me-home-not-found',
    templateUrl: './not-found.component.html',
    styleUrls: ['./not-found.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class NotFoundComponent {}

@NgModule({
  imports: [],
  declarations: [NotFoundComponent],
})
export class NotFoundModule {}
