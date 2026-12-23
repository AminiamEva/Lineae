// clang -framework AppKit apps/desktop/src-tauri/src/window_fill.m tests/macos-titlebar.m -o /tmp/lineae-titlebar && /tmp/lineae-titlebar
#import <AppKit/AppKit.h>

extern double lineae_macos_titlebar_height(NSView *webview);

int main(void) {
    @autoreleasepool {
        [NSApplication sharedApplication];
        [NSApp setActivationPolicy:NSApplicationActivationPolicyRegular];
        NSWindow *window = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 800, 540)
            styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable |
                      NSWindowStyleMaskResizable | NSWindowStyleMaskFullSizeContentView
            backing:NSBackingStoreBuffered defer:NO];
        window.collectionBehavior = NSWindowCollectionBehaviorFullScreenPrimary;
        window.titlebarAppearsTransparent = YES;
        [window center];
        [window makeKeyAndOrderFront:nil];

        NSNotificationCenter *events = NSNotificationCenter.defaultCenter;
        __block double initial, fullscreen;
        [events addObserverForName:NSWindowDidEnterFullScreenNotification object:window queue:nil
            usingBlock:^(__unused NSNotification *note) {
                fullscreen = lineae_macos_titlebar_height(window.contentView);
                dispatch_async(dispatch_get_main_queue(), ^{ [window toggleFullScreen:nil]; });
            }];
        [events addObserverForName:NSWindowDidExitFullScreenNotification object:window queue:nil
            usingBlock:^(__unused NSNotification *note) {
                double restored = lineae_macos_titlebar_height(window.contentView);
                NSLog(@"Caption heights: windowed %g, fullscreen %g, restored %g", initial, fullscreen, restored);
                exit(initial > 0 && fullscreen == 0 && restored == initial ? 0 : 1);
            }];
        dispatch_async(dispatch_get_main_queue(), ^{
            initial = lineae_macos_titlebar_height(window.contentView);
            [window toggleFullScreen:nil];
        });
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 10 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
            NSLog(@"Timed out waiting for fullscreen transitions");
            exit(1);
        });
        [NSApp run];
    }
}
