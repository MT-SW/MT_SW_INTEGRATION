// SPDX-FileCopyrightText: 2026 bruschill (github.com/bruschill/ha-meshtasticd)
// SPDX-License-Identifier: MIT

// Some factory MeshTadpoles return a raw ASCII product in place of the
// standard USB string descriptor. Linux omits sysfs/product for these sticks.
// Read only the selected device. Never print its descriptor or embedded ID.
#include <endian.h>
#include <fcntl.h>
#include <linux/usb/ch9.h>
#include <linux/usbdevice_fs.h>
#include <stdio.h>
#include <string.h>
#include <sys/ioctl.h>
#include <unistd.h>

int main(int argc, char **argv) {
    if (argc != 2)
        return 1;
    int fd = open(argv[1], O_RDWR | O_CLOEXEC | O_NOFOLLOW);
    struct usb_device_descriptor device;
    // Exit 2 lets the launcher retry temporary I/O failures during insertion.
    if (fd < 0)
        return 2;
    ssize_t length = read(fd, &device, sizeof device);
    if (length < 0)
        return 2;
    if (length != sizeof device || le16toh(device.idVendor) != 0x1a86 ||
        le16toh(device.idProduct) != 0x5512 || !device.iProduct)
        return 1;

    unsigned char data[255];
    struct usbdevfs_ctrltransfer request = {
        .bRequestType = USB_DIR_IN | USB_TYPE_STANDARD | USB_RECIP_DEVICE,
        .bRequest = USB_REQ_GET_DESCRIPTOR,
        .wValue = (USB_DT_STRING << 8) | device.iProduct,
        .wIndex = 0x0409,
        .wLength = sizeof data,
        .timeout = 1500,
        .data = data,
    };
    int size = ioctl(fd, USBDEVFS_CONTROL, &request);
    if (size < 0)
        return 2;
    // Compare the terminating NUL as well. Never accept an arbitrary prefix.
    if (size < (int)sizeof "MESHTOAD" || memcmp(data, "MESHTOAD", sizeof "MESHTOAD"))
        return 1;
    puts("MESHTOAD");
    return 0;
}
