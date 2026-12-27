import { waitForAsync, ComponentFixture, TestBed } from '@angular/core/testing';

import { FilesFilesItemComponent, FilesFilesItemDialogMoveComponent, FilesFilesItemDialogRemoveComponent } from './files-files-item.component';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatRadioModule } from '@angular/material/radio';
import { DefaultLangChangeEvent, LangChangeEvent, TranslateModule, TranslateService, TranslationChangeEvent } from '@ngx-translate/core';
import { BytesSizeModule } from '../../../utils/pipes/bytes-size.pipe';
import { BrowserModule, By } from '@angular/platform-browser';
import { FilesFile } from '@seed-me-home/models';
import { formatDateTime } from '../../../utils/date/date.utils';
import { EventEmitter } from '@angular/core';
import { FilesFilesService } from '../files-files.service';
import { of } from 'rxjs';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { FormsModule } from '@angular/forms';

const files1: FilesFile = {
  path: 'dir1',
  fullpath: 'downloaded_test/dir1',
  size: 500000,
  downloaded: 210000,
  isDirectory: true,
  modifiedDate: new Date(0),
  downloadStarted: undefined,
  children: [
    {
      path: 'file1',
      fullpath: 'downloaded_test/dir1/file1',
      size: 100000,
      downloaded: 10000,
      isDirectory: false,
      modifiedDate: new Date(2),
      downloadStarted: undefined,
      children: [],
    },
    {
      path: 'dir2',
      fullpath: 'downloaded_test/dir1/dir2',
      size: 200000,
      downloaded: 0,
      isDirectory: true,
      modifiedDate: new Date(1),
      downloadStarted: undefined,
      children: [
        {
          path: 'file2_1',
          fullpath: 'downloaded_test/dir1/dir2/file2_1',
          size: 200000,
          downloaded: 0,
          isDirectory: false,
          modifiedDate: new Date(4),
          downloadStarted: undefined,
          children: [],
        },
      ],
    },
  ],
};

describe('FilesFilesItemComponent', () => {
  let component: FilesFilesItemComponent;
  let fixture: ComponentFixture<FilesFilesItemComponent>;
  let filesFilesService: FilesFilesServiceMock;
  let dialog: MatDialog;

  beforeEach(waitForAsync(() => {
    //noinspection JSIgnoredPromiseFromCall
    TestBed.configureTestingModule({
      imports: [MatIconModule, MatProgressBarModule, MatMenuModule, TranslateModule, MatDialogModule, BytesSizeModule, NoopAnimationsModule, BrowserModule],
      declarations: [FilesFilesItemComponent],
      providers: [
        { provide: FilesFilesService, useClass: FilesFilesServiceMock },
        { provide: TranslateService, useClass: TranslateServiceStub },
        { provide: MatDialog, useClass: MdDialogMock },
      ],
    }).compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(FilesFilesItemComponent);
    component = fixture.componentInstance;

    filesFilesService = TestBed.inject(FilesFilesService) as unknown as FilesFilesServiceMock;

    dialog = TestBed.inject(MatDialog);
    jest.spyOn(dialog, 'open');

    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should display the progress only during the download', () => {
    const label = (downloaded: number, downloadStarted?: Date) => {
      component.file = { ...files1, children: [], size: 1000, downloaded, downloadStarted };
      fixture.changeDetectorRef.markForCheck();
      fixture.detectChanges();
      return fixture.debugElement.query(By.css('.info .done')).nativeElement.textContent;
    };
    expect(label(0)).toBe('');
    expect(label(1000)).toBe('');
    expect(label(5, new Date(Date.now() - 60000))).toBe('0 %');
    expect(label(999)).toBe('99 %');
    expect(label(500, new Date(Date.now() - 60000))).toMatch(/^50 % · .+/);
  });

  it('should display items value', () => {
    component.file = files1;
    // the REST API returns strings instead of dates
    component.file.children[1].children[0].modifiedDate = '2019-05-24T11:34:35.159Z' as unknown as Date;

    fixture.detectChanges();

    expect(fixture.debugElement.queryAll(By.css('.title')).length).toBe(4);
    expect(fixture.debugElement.queryAll(By.css('.title span'))[0].nativeElement.textContent).toBe(files1.path);
    expect(fixture.debugElement.queryAll(By.css('.title span'))[1].nativeElement.textContent).toBe(files1.children[0].path);
    expect(fixture.debugElement.queryAll(By.css('.title span'))[2].nativeElement.textContent).toBe(files1.children[1].path);
    expect(fixture.debugElement.queryAll(By.css('.title span'))[3].nativeElement.textContent).toBe(files1.children[1].children[0].path);

    expect(fixture.debugElement.queryAll(By.css('.size')).length).toBe(4);
    expect(fixture.debugElement.query(By.css('.size')).nativeElement.textContent).toBe((files1.size / 1024).toFixed(2) + ' KB');

    expect(fixture.debugElement.queryAll(By.css('.date')).length).toBe(4);
    expect(fixture.debugElement.query(By.css('.date')).nativeElement.textContent).toBe(formatDateTime(files1.modifiedDate));
  });

  it('should display directory closed and open it on click', () => {
    component.file = files1;

    fixture.detectChanges();

    expect(fixture.debugElement.queryAll(By.css('.title mat-icon')).length).toBe(8);
    expect(fixture.debugElement.queryAll(By.css('.title mat-icon'))[0].nativeElement.textContent).toBe('chevron_right');
    expect(fixture.debugElement.queryAll(By.css('.title mat-icon'))[4].nativeElement.textContent).toBe('chevron_right');

    expect(fixture.debugElement.queryAll(By.css('.children')).length).toBe(2);
    expect(fixture.debugElement.queryAll(By.css('.children.open')).length).toBe(0);

    fixture.debugElement.queryAll(By.css('.title mat-icon'))[0].nativeElement.click();
    fixture.detectChanges();
    expect(fixture.debugElement.queryAll(By.css('.children.open')).length).toBe(1);
    expect(fixture.debugElement.queryAll(By.css('.title mat-icon'))[0].nativeElement.textContent).toBe('expand_more');
    expect(fixture.debugElement.queryAll(By.css('.title mat-icon'))[4].nativeElement.textContent).toBe('chevron_right');

    fixture.debugElement.queryAll(By.css('.title mat-icon'))[4].nativeElement.click();
    fixture.detectChanges();
    expect(fixture.debugElement.queryAll(By.css('.children.open')).length).toBe(2);
    expect(fixture.debugElement.queryAll(By.css('.title mat-icon'))[0].nativeElement.textContent).toBe('expand_more');
    expect(fixture.debugElement.queryAll(By.css('.title mat-icon'))[4].nativeElement.textContent).toBe('expand_more');

    fixture.debugElement.queryAll(By.css('.title mat-icon'))[0].nativeElement.click();
    fixture.detectChanges();
    expect(fixture.debugElement.queryAll(By.css('.children.open')).length).toBe(1);
    expect(fixture.debugElement.queryAll(By.css('.title mat-icon'))[0].nativeElement.textContent).toBe('chevron_right');
    expect(fixture.debugElement.queryAll(By.css('.title mat-icon'))[4].nativeElement.textContent).toBe('expand_more');
  });

  it('icon before name should be the right one', () => {
    component.file = files1;

    // directory downloaded => warn chevron_right
    fixture.detectChanges();
    expect(fixture.debugElement.queryAll(By.css('.title mat-icon')).length).toBe(8);
    expect(fixture.debugElement.queryAll(By.css('.title mat-icon'))[4].nativeElement.textContent).toBe('chevron_right');
    expect(fixture.debugElement.queryAll(By.css('.title mat-icon'))[4].classes['mat-warn']).toBe(true);
    expect(fixture.debugElement.queryAll(By.css('.progress mat-progress-bar'))[2].attributes['aria-valuenow']).toBe('0');

    // file not downloaded => warn save_alt
    fixture.detectChanges();
    expect(fixture.debugElement.queryAll(By.css('.title mat-icon')).length).toBe(8);
    expect(fixture.debugElement.queryAll(By.css('.title mat-icon'))[6].nativeElement.textContent).toBe('save_alt');
    expect(fixture.debugElement.queryAll(By.css('.title mat-icon'))[6].classes['mat-warn']).toBe(true);
    expect(fixture.debugElement.queryAll(By.css('.progress mat-progress-bar'))[3].attributes['aria-valuenow']).toBe('0');

    // file started downloaded => primary save_alt
    component.file.children[1].children[0].downloaded = component.file.children[1].children[0].size / 4;
    fixture.detectChanges();
    expect(fixture.debugElement.queryAll(By.css('.title mat-icon')).length).toBe(8);
    expect(fixture.debugElement.queryAll(By.css('.title mat-icon'))[6].nativeElement.textContent).toBe('save_alt');
    expect(fixture.debugElement.queryAll(By.css('.title mat-icon'))[6].classes['mat-primary']).toBe(true);
    expect(fixture.debugElement.queryAll(By.css('.progress mat-progress-bar'))[3].attributes['aria-valuenow']).toBe('25');

    // file finished downloaded => primary done
    component.file.children[1].children[0].downloaded = component.file.children[1].children[0].size;
    fixture.detectChanges();
    expect(fixture.debugElement.queryAll(By.css('.title mat-icon')).length).toBe(8);
    expect(fixture.debugElement.queryAll(By.css('.title mat-icon'))[6].nativeElement.textContent).toBe('done');
    expect(fixture.debugElement.queryAll(By.css('.title mat-icon'))[6].classes['mat-primary']).toBe(true);
    expect(fixture.debugElement.queryAll(By.css('.progress mat-progress-bar'))[3].attributes['aria-valuenow']).toBe('100');

    // directory started downloaded => primary chevron_right
    component.file.children[1].downloaded = component.file.children[1].size / 4;
    fixture.detectChanges();
    expect(fixture.debugElement.queryAll(By.css('.title mat-icon')).length).toBe(8);
    expect(fixture.debugElement.queryAll(By.css('.title mat-icon'))[4].nativeElement.textContent).toBe('chevron_right');
    expect(fixture.debugElement.queryAll(By.css('.title mat-icon'))[4].classes['mat-warn']).toBe(true);
    expect(fixture.debugElement.queryAll(By.css('.progress mat-progress-bar'))[2].attributes['aria-valuenow']).toBe('25');

    // directory finished downloaded => primary chevron_right
    component.file.children[1].downloaded = component.file.children[1].size;
    fixture.detectChanges();
    expect(fixture.debugElement.queryAll(By.css('.title mat-icon')).length).toBe(8);
    expect(fixture.debugElement.queryAll(By.css('.title mat-icon'))[4].nativeElement.textContent).toBe('chevron_right');
    expect(fixture.debugElement.queryAll(By.css('.title mat-icon'))[4].classes['mat-primary']).toBe(true);
    expect(fixture.debugElement.queryAll(By.css('.progress mat-progress-bar'))[2].attributes['aria-valuenow']).toBe('100');
  });

  // files1 is not complete: it cannot be moved
  it('should delete file on click', () => {
    expect.assertions(5);

    component.removeFileEvent.subscribe((event) => {
      expect(event).toBe(files1);
    });

    component.file = files1;
    component.removeEnable = true;
    fixture.detectChanges();

    // action menu
    component.menuTrigger.openMenu();
    fixture.detectChanges();
    expect(fixture.debugElement.queryAll(By.css('.mat-mdc-menu-content')).length).toBe(1);
    const menuContent = fixture.debugElement.queryAll(By.css('.mat-mdc-menu-content'))[0];
    expect(menuContent.queryAll(By.css('button')).length).toBe(1);
    expect(menuContent.queryAll(By.css('button'))[0].nativeElement.textContent).toBe('delete_forever[this is a fake translation of file.erase]');
    // remove the file
    menuContent.queryAll(By.css('button'))[0].nativeElement.click();

    fixture.detectChanges();
    expect(dialog.open).toHaveBeenCalled();
  });

  it('should move file on click', () => {
    expect.assertions(4);

    component.file = { ...files1, downloaded: files1.size };
    component.removeEnable = false;
    fixture.detectChanges();

    // action menu
    component.menuTrigger.openMenu();
    fixture.detectChanges();
    expect(fixture.debugElement.queryAll(By.css('.mat-mdc-menu-content')).length).toBe(1);
    const menuContent = fixture.debugElement.queryAll(By.css('.mat-mdc-menu-content'))[0];
    expect(menuContent.queryAll(By.css('button')).length).toBe(1);
    expect(menuContent.queryAll(By.css('button'))[0].nativeElement.textContent).toBe('input[this is a fake translation of file.move]');
    // move the file
    menuContent.queryAll(By.css('button'))[0].nativeElement.click();

    fixture.detectChanges();
    expect(dialog.open).toHaveBeenCalled();
  });

  it('click on header should toggle the sort', () => {
    component.index = 0;

    let selected = '';
    component.toggleSortEvent.subscribe((value) => (selected = value));
    fixture.detectChanges();

    fixture.debugElement.query(By.css('.header .size')).triggerEventHandler('click', null);
    expect(selected).toBe('size');

    fixture.debugElement.query(By.css('.header .size')).triggerEventHandler('click', null);
    expect(selected).toBe('size');

    fixture.debugElement.query(By.css('.header .done')).triggerEventHandler('click', null);
    expect(selected).toBe('progress');

    fixture.debugElement.query(By.css('.header .date')).triggerEventHandler('click', null);
    expect(selected).toBe('date');
  });
});

describe('FilesFilesItemDialogRemoveComponent', () => {
  let component: FilesFilesItemDialogRemoveComponent;
  let fixture: ComponentFixture<FilesFilesItemDialogRemoveComponent>;
  let dialogRef: MatDialogRef<FilesFilesItemDialogRemoveComponent>;

  beforeEach(waitForAsync(() => {
    //noinspection JSIgnoredPromiseFromCall
    TestBed.configureTestingModule({
      imports: [MatDialogModule, NoopAnimationsModule, BrowserModule, TranslateModule],
      declarations: [FilesFilesItemDialogRemoveComponent],
      providers: [
        { provide: FilesFilesService, useClass: FilesFilesServiceMock },
        { provide: MAT_DIALOG_DATA, useValue: {} },
        { provide: MatDialogRef, useClass: MatDialogRefMock },
        { provide: TranslateService, useClass: TranslateServiceStub },
      ],
    }).compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(FilesFilesItemDialogRemoveComponent);
    component = fixture.componentInstance;

    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('click should close the dialog', () => {
    dialogRef = TestBed.inject(MatDialogRef);
    jest.spyOn(dialogRef, 'close');

    expect(fixture.debugElement.queryAll(By.css('button')).length).toBe(2);
    fixture.debugElement.queryAll(By.css('button'))[0].triggerEventHandler('click', null);
    expect(dialogRef.close).toHaveBeenCalled();
  });
});

describe('FilesFilesItemDialogMoveComponent', () => {
  let component: FilesFilesItemDialogMoveComponent;
  let fixture: ComponentFixture<FilesFilesItemDialogMoveComponent>;
  let dialogRef: MatDialogRef<FilesFilesItemDialogMoveComponent>;

  beforeEach(waitForAsync(() => {
    //noinspection JSIgnoredPromiseFromCall
    TestBed.configureTestingModule({
      imports: [MatDialogModule, NoopAnimationsModule, BrowserModule, TranslateModule, MatFormFieldModule, MatInputModule, FormsModule, MatRadioModule, MatCheckboxModule],
      declarations: [FilesFilesItemDialogMoveComponent],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: {} },
        { provide: MatDialogRef, useClass: MatDialogRefMock },
        { provide: TranslateService, useClass: TranslateServiceStub },
      ],
    }).compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(FilesFilesItemDialogMoveComponent);
    component = fixture.componentInstance;

    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('click should close the dialog', () => {
    dialogRef = TestBed.inject(MatDialogRef);
    jest.spyOn(dialogRef, 'close');

    expect(fixture.debugElement.queryAll(By.css('button')).length).toBe(2);
    fixture.debugElement.queryAll(By.css('button'))[0].triggerEventHandler('click', null);
    expect(dialogRef.close).toHaveBeenCalled();
  });
});

class FilesFilesServiceMock {
  calculateTrgPath() {}
  moveFile(): Promise<void> {
    return new Promise<void>((resolve) => {
      resolve();
    });
  }
}

class TranslateServiceStub {
  //noinspection JSUnusedGlobalSymbols
  public onTranslationChange: EventEmitter<TranslationChangeEvent> = new EventEmitter();
  //noinspection JSUnusedGlobalSymbols
  public onLangChange: EventEmitter<LangChangeEvent> = new EventEmitter();
  //noinspection JSUnusedGlobalSymbols
  public onDefaultLangChange: EventEmitter<DefaultLangChangeEvent> = new EventEmitter();

  public use() {}

  //noinspection JSMethodCanBeStatic
  public get(key: any): any {
    return of('[this is a fake translation of ' + key + ']');
  }
}

export class MdDialogMock {
  // When the component calls this.dialog.open(...) we'll return an object
  // with an afterClosed method that allows to subscribe to the dialog result observable.
  open() {
    return {
      afterClosed: () => of({}),
    };
  }
}

export class MatDialogRefMock {
  close() {}
}
