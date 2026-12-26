import { RefreshService } from './refresh.service';

describe('RefreshService', () => {
  let service: RefreshService;
  beforeEach(() => (service = new RefreshService()));

  it('should only publish the changes of the refreshing state', () => {
    const received: boolean[] = [];
    service.revfreshingObservable().subscribe((status) => received.push(status.refreshing));

    service.setRefreshing(true);
    service.setRefreshing(true);
    service.setRefreshing(false);

    expect(received).toEqual([false, true, false]);
  });

  it('should launch every registered callback, only once', () => {
    const first = jest.fn();
    const second = jest.fn();
    const refreshFirst = () => first();
    service.setRefreshingTimout(21, refreshFirst);
    service.setRefreshingTimout(21, refreshFirst);
    service.setRefreshingTimout(60, () => second());

    service.launchRefresh();

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });
});
