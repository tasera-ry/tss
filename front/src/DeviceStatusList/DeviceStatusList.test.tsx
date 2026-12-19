import { TestProviders } from '@/_TestUtils/TestProvides';
import { render, screen } from '@testing-library/react';
import api from '../api/api';
import { DeviceStatusList } from './DeviceStatusList';

vi.mock('../api/api');

describe('ButtonComponent', () => {
  it('fetches and displays devices successfully', async () => {
    const mockDevices = [
      { id: 1, device_name: 'Device 1', status: 'free' },
      { id: 2, device_name: 'Device 2', status: 'reserved' },
    ];
    vi.mocked(api.getAllDevices).mockResolvedValue(mockDevices);

    render(<DeviceStatusList />, { wrapper: TestProviders });
    expect(await screen.findByText('Device 1')).toBeInTheDocument();
    expect(await screen.findByText('Device 2')).toBeInTheDocument();
  });
});
