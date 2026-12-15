// ignore: unused_import
import 'package:intl/intl.dart' as intl;
import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for English (`en`).
class AppLocalizationsEn extends AppLocalizations {
  AppLocalizationsEn([String locale = 'en']) : super(locale);

  @override
  String get appTitle => 'Avid';

  @override
  String get splashTagline => 'Owner panel';

  @override
  String get loginHeading => 'Sign in to Avid';

  @override
  String get loginSubtitle =>
      'Sign in to manage your menu, orders and inventory';

  @override
  String get phoneLabel => 'Mobile number';

  @override
  String get phoneHint => '09123456789';

  @override
  String get passwordLabel => 'Password';

  @override
  String get codeLabel => 'Verification code';

  @override
  String get actionContinue => 'Continue';

  @override
  String get actionChangeNumber => 'Change number';

  @override
  String get actionLogin => 'Sign in';

  @override
  String get actionSendCode => 'Send code';

  @override
  String get actionResendCode => 'Send again';

  @override
  String get actionRetry => 'Try again';

  @override
  String get actionSwitchTheme => 'Switch theme';

  @override
  String get actionLogout => 'Sign out';

  @override
  String get busy => 'Please wait…';

  @override
  String resendIn(int seconds) {
    return 'You can resend in $seconds seconds';
  }

  @override
  String get errorRequired => 'This field is required';

  @override
  String get errorPhoneInvalid => 'That mobile number is not valid';

  @override
  String get errorCodeInvalid => 'The code has 6 digits';

  @override
  String get errorPasswordTooShort => 'Password must be at least 6 characters';

  @override
  String get errorPasswordTooLong => 'Password must be at most 50 characters';

  @override
  String get errorOffline => 'No internet connection';

  @override
  String get errorTimeout => 'The server did not answer in time';

  @override
  String get errorUnauthorized =>
      'Your session has expired; please sign in again';

  @override
  String get errorThrottled => 'Too many requests; try again shortly';

  @override
  String get errorInvalidRequest => 'The submitted data is not valid';

  @override
  String get errorServer => 'Server error; try again later';

  @override
  String get errorCancelled => 'The request was cancelled';

  @override
  String get errorUnknown => 'Unknown error';

  @override
  String get errorPlanUpgrade =>
      'Upgrade your subscription plan to use this feature.';

  @override
  String get errorMin => 'The value is below the allowed minimum';

  @override
  String get errorMax => 'The value is above the allowed maximum';

  @override
  String get errorMaxLength => 'The text is too long';

  @override
  String get errorOptionGroupUnknown =>
      'The selected option group is not on this item';

  @override
  String get errorOptionUnknown => 'The selected option is not in this group';

  @override
  String shellGreeting(String name) {
    return 'Hello, $name';
  }

  @override
  String shellBusinessName(String business) {
    return 'Business: $business';
  }

  @override
  String get shellBusinessMissing => 'No business name yet';

  @override
  String get shellBaseNotice =>
      'This build is the base only: networking, session and theme are wired up; owner screens come in the next phases.';

  @override
  String get shellSessionTitle => 'Session';

  @override
  String get shellLastFeedOutcome => 'Last feed outcome';

  @override
  String get shellLastFeedCheck => 'Last server time';

  @override
  String get shellPollInterval => 'Poll interval';

  @override
  String get assistantTitle => 'Avid assistant';

  @override
  String get assistantTooltipConversations => 'Chat list';

  @override
  String get assistantConversations => 'Chats';

  @override
  String get assistantUntitled => 'Untitled chat';

  @override
  String get assistantEmptyConversations => 'No chats yet';

  @override
  String get assistantNoMessages => 'This chat has no messages yet';

  @override
  String get assistantIntro =>
      'The assistant can read your menu, orders and inventory. Ask a question and it answers with your real numbers.';

  @override
  String get assistantComposerHint =>
      'e.g. how did sales look over the last week?';

  @override
  String get assistantReplyAuthor => 'Assistant';

  @override
  String assistantMessageCount(int count) {
    return '$count messages';
  }

  @override
  String get assistantChanges => 'Changes';

  @override
  String get assistantActionApproved => 'Done';

  @override
  String get assistantActionRejected => 'Declined';

  @override
  String get assistantRecipeSuggested => 'Recipe build is recommended';

  @override
  String get assistantRecipeNotSuggested => 'Recipe build not recommended';

  @override
  String get assistantRecipeReason => 'Reason';

  @override
  String get assistantRecipeBuild => 'Build recipe';

  @override
  String get assistantRecipeAddToInventory => 'Add to inventory';

  @override
  String get assistantRecipeMissing => 'Not in inventory';

  @override
  String assistantRecipeInStock(String stock) {
    return 'In stock: $stock';
  }

  @override
  String get assistantConfirmHint =>
      'Confirming applies this change to your menu and inventory.';

  @override
  String get assistantActionFailed =>
      'Confirmation failed; the proposal has not been applied.';

  @override
  String get assistantActionExpired =>
      'This proposal has expired; please ask again.';

  @override
  String assistantActionExpires(String time) {
    return 'This proposal is valid until $time.';
  }

  @override
  String get assistantConfirmationPhraseHint => 'Type the confirmation phrase';

  @override
  String assistantConfirmationPhraseHelp(String phrase) {
    return 'Type «$phrase» exactly to apply this change.';
  }

  @override
  String get assistantDeleteTitle => 'Delete this chat?';

  @override
  String get assistantDeleteBody =>
      'Every message in this chat is deleted for good.';

  @override
  String get actionSend => 'Send';

  @override
  String get actionNewChat => 'New chat';

  @override
  String get actionDelete => 'Delete';

  @override
  String get actionConfirm => 'Confirm';

  @override
  String get actionCancel => 'Cancel';

  @override
  String get actionRefresh => 'Refresh';

  @override
  String get actionDismissNotice => 'Dismiss message';

  @override
  String get ordersTitle => 'Orders';

  @override
  String get ordersToday => 'Today\'s orders';

  @override
  String get ordersActive => 'Active';

  @override
  String get ordersEmpty => 'No orders found';

  @override
  String get ordersLoading => 'Loading orders...';

  @override
  String get ordersLoadMore => 'Load more orders';

  @override
  String get ordersLoadingMore => 'Loading more orders...';

  @override
  String get ordersEndOfList => 'All orders loaded';

  @override
  String get ordersSearchHint => 'Search by number, name or table...';

  @override
  String get ordersAll => 'All';

  @override
  String get ordersFilterStatus => 'Status';

  @override
  String get ordersFilterType => 'Type';

  @override
  String get ordersNewOrder => 'New order';

  @override
  String get ordersTools => 'Tools';

  @override
  String get ordersDetail => 'Order details';

  @override
  String get ordersCustomer => 'Customer';

  @override
  String get ordersItems => 'Items';

  @override
  String get ordersTotal => 'Total';

  @override
  String get ordersHistory => 'Status history';

  @override
  String get ordersCancelReason => 'Cancel reason';

  @override
  String get ordersNotes => 'Note';

  @override
  String get ordersCancelTitle => 'Cancel this order?';

  @override
  String get ordersCancelBody => 'Cancel this order? This cannot be undone.';

  @override
  String get ordersCancelReasonHint =>
      'Cancel reason (optional, max 500 chars)';

  @override
  String get ordersConfirmCancel => 'Yes, cancel it';

  @override
  String ordersNewArrived(String number) {
    return 'New order placed: $number';
  }

  @override
  String get ordersOffline =>
      'Offline; retrying automatically. Tap try again for an immediate retry.';

  @override
  String ordersFromTable(String table) {
    return 'Table $table';
  }

  @override
  String get navOrders => 'Orders';

  @override
  String get navAssistant => 'Assistant';

  @override
  String get orderStatusPending => 'Pending';

  @override
  String get orderStatusConfirmed => 'Confirmed';

  @override
  String get orderStatusPreparing => 'Preparing';

  @override
  String get orderStatusReady => 'Ready';

  @override
  String get orderStatusServed => 'Served';

  @override
  String get orderStatusCompleted => 'Completed';

  @override
  String get orderStatusCancelled => 'Cancelled';

  @override
  String get orderTypeDineIn => 'Dine-in';

  @override
  String get orderTypeTakeaway => 'Takeaway';

  @override
  String get orderTypeDelivery => 'Delivery';

  @override
  String get orderActionConfirmed => 'Confirm order';

  @override
  String get orderActionPreparing => 'Start preparing';

  @override
  String get orderActionReady => 'Mark ready';

  @override
  String get orderActionServed => 'Mark served';

  @override
  String get orderActionCompleted => 'Complete order';

  @override
  String get orderActionCancelled => 'Cancel order';

  @override
  String get navDebts => 'Debts';

  @override
  String get debtsTitle => 'Customer debts';

  @override
  String get debtsSearchHint => 'Search by name, phone or order number…';

  @override
  String get debtsLoading => 'Loading debts…';

  @override
  String get debtsEmpty => 'No debts found';

  @override
  String get debtsEmptyBody => 'Credit orders collect here as customer debts.';

  @override
  String get debtsLoadMore => 'Load more debts';

  @override
  String get debtsLoadingMore => 'Loading more debts…';

  @override
  String get debtsEndOfList => 'All debts loaded';

  @override
  String get debtsSummaryCount => 'Debts';

  @override
  String get debtsSummaryPaid => 'Paid';

  @override
  String get debtsSummaryBalance => 'Outstanding';

  @override
  String get debtsBalance => 'Outstanding balance';

  @override
  String get debtsTotal => 'Total';

  @override
  String get debtsPaid => 'Paid';

  @override
  String get debtsPhone => 'Phone';

  @override
  String get debtsOrderNumber => 'Order';

  @override
  String get debtsDetailTitle => 'Debt details';

  @override
  String get debtsDetailLoadFailedBody =>
      'Could not load this debt; try again.';

  @override
  String get debtsViewOrder => 'View order';

  @override
  String get debtsHistory => 'Order history';

  @override
  String get debtsSettleTitle => 'Settlement';

  @override
  String get debtsSettleAmountLabel => 'Settlement amount (Toman)';

  @override
  String get debtsSettleAmountHint => 'e.g. 200000';

  @override
  String get debtsSettleAction => 'Record settlement';

  @override
  String get debtsSettleConfirmTitle => 'Confirm settlement';

  @override
  String debtsSettleConfirmBody(String amount, String customer) {
    return 'Settle $amount of $customer\'s debt?';
  }

  @override
  String get debtsSettleSuccess => 'Settlement recorded';

  @override
  String get debtsSettledFully => 'This debt is fully settled';

  @override
  String get debtsAccessDeniedTitle => 'No access to debts';

  @override
  String get debtsAccessDeniedBody =>
      'This section is not available for your account. If you are an employee, ask the owner for debt access; if your plan does not include it, upgrade your subscription.';

  @override
  String get debtsNotFound => 'This debt was not found';

  @override
  String get debtsNotFoundBody =>
      'It may be settled already, or its order cancelled.';

  @override
  String get debtsOffline =>
      'No internet connection; try again once you are back online.';

  @override
  String get debtsAmountRequired => 'Enter an amount';

  @override
  String get debtsAmountInvalid => 'That amount is not valid';

  @override
  String get debtsAmountPositive => 'The amount must be greater than zero';

  @override
  String get debtsAmountExceeds =>
      'The amount is more than the outstanding balance';

  @override
  String get debtsAmountTooLarge =>
      'One settlement is at most one billion tomans';

  @override
  String get manualOrderAction => 'Manual order';

  @override
  String get manualOrderTitle => 'Manual order';

  @override
  String get manualOrderMenu => 'Menu';

  @override
  String get manualOrderMenusEmpty => 'No menu yet';

  @override
  String get manualOrderMenusEmptyBody =>
      'Create a menu in the web panel first; its items show up here.';

  @override
  String get manualOrderMenuEmpty => 'This menu has no items';

  @override
  String get manualOrderMenuEmptyBody =>
      'Add items from the web panel and try again.';

  @override
  String get manualOrderNoMatchingItems => 'No item matches that name';

  @override
  String get manualOrderSearchHint => 'Search items…';

  @override
  String get manualOrderItems => 'Order items';

  @override
  String get manualOrderNoLines => 'No item picked yet';

  @override
  String get manualOrderOptionGroups => 'has options';

  @override
  String get manualOrderRequired => 'Required';

  @override
  String get manualOrderAdd => 'Add';

  @override
  String get manualOrderUnavailable => 'Unavailable';

  @override
  String get manualOrderUnknownItem => 'Removed item';

  @override
  String get manualOrderEstimatedTotal => 'Estimated total';

  @override
  String get manualOrderDecrease => 'Decrease';

  @override
  String get manualOrderIncrease => 'Increase';

  @override
  String get manualOrderRemove => 'Remove line';

  @override
  String get manualOrderCustomerName => 'Customer name';

  @override
  String get manualOrderCustomerPhone => 'Phone (optional)';

  @override
  String get manualOrderCustomerPhoneCredit => 'Phone (required for credit)';

  @override
  String get manualOrderType => 'Order type';

  @override
  String get manualOrderTable => 'Table number';

  @override
  String get manualOrderNotes => 'Note (optional)';

  @override
  String get manualOrderPayment => 'Payment method';

  @override
  String get manualOrderPaymentCash => 'Cash';

  @override
  String get manualOrderPaymentCard => 'Card';

  @override
  String get manualOrderPaymentCredit => 'Credit';

  @override
  String get manualOrderSubmit => 'Place order';

  @override
  String get manualOrderSubmitting => 'Placing…';

  @override
  String manualOrderSuccess(String number) {
    return 'Order $number placed';
  }

  @override
  String get navMenu => 'Menu';

  @override
  String get menuTitle => 'Menus';

  @override
  String get menuDetailTitle => 'Menu details';

  @override
  String get menuItemDetailTitle => 'Item details';

  @override
  String get menuDetailLoading => 'Loading menu…';

  @override
  String get menuItemLoading => 'Loading item…';

  @override
  String get menuLoadFailed => 'Could not load menus';

  @override
  String get menuDetailLoadFailed => 'Could not load this menu';

  @override
  String get menuItemLoadFailed => 'Could not load this item';

  @override
  String get menuEmpty => 'No menu yet';

  @override
  String get menuEmptyBody =>
      'Create a menu in the web panel first; categories and items show up here.';

  @override
  String get menuDetailEmpty => 'This menu has no items';

  @override
  String get menuDetailEmptyBody =>
      'Create the first item with the “New item” button.';

  @override
  String get menuItemNotFound => 'This item was not found in the menu';

  @override
  String get menuItemNotFoundBody =>
      'It may have been removed; try again to refresh the menu.';

  @override
  String menuCategoriesCount(String count) {
    return '$count categories';
  }

  @override
  String menuItemsCount(String count) {
    return '$count items';
  }

  @override
  String get menuItemPrice => 'Price';

  @override
  String get menuItemAvailable => 'Available';

  @override
  String get menuItemUnavailable => 'Unavailable';

  @override
  String get menuItemDescription => 'Description';

  @override
  String get menuItemOptions => 'Option groups';

  @override
  String get menuItemNoOptions => 'This item has no option groups';

  @override
  String get menuRequiredOption => 'Required';

  @override
  String get menuEditOpen => 'Edit item';

  @override
  String get menuEditTitle => 'Edit menu item';

  @override
  String menuEditTitleNamed(String name) {
    return 'Edit “$name”';
  }

  @override
  String get menuEditLoading => 'Loading the item for editing…';

  @override
  String get menuEditLoadFailed => 'Could not load this item for editing';

  @override
  String get menuEditNotFound => 'This item is no longer in the menu';

  @override
  String get menuEditNotFoundBody =>
      'It may have been removed from the web panel; go back to the menu.';

  @override
  String get menuEditPriceLabel => 'Price (toman)';

  @override
  String get menuEditPriceHint => 'e.g. 50000';

  @override
  String get menuEditDescriptionLabel => 'Description';

  @override
  String get menuEditAvailableLabel => 'Available to order';

  @override
  String get menuEditAvailableHint =>
      'An unavailable item still shows in the menu but cannot be ordered.';

  @override
  String get menuEditUnpublished => 'Unpublished';

  @override
  String get menuEditUnpublishedBody =>
      'These changes only live on your phone; nothing is applied to the menu until you publish.';

  @override
  String menuEditPendingCount(String count) {
    return '$count unpublished changes';
  }

  @override
  String get menuEditDiffTitle => 'Changes waiting to be published';

  @override
  String menuEditDiffPrice(String from, String to) {
    return 'Price: from $from to $to';
  }

  @override
  String menuEditDiffDescription(String from, String to) {
    return 'Description: from $from to $to';
  }

  @override
  String menuEditDiffAvailable(String from, String to) {
    return 'Availability: from $from to $to';
  }

  @override
  String get menuEditFieldPrice => 'Price';

  @override
  String get menuEditFieldDescription => 'Description';

  @override
  String get menuEditFieldAvailable => 'Availability';

  @override
  String get menuEditEmptyValue => '—';

  @override
  String get menuEditPublish => 'Publish changes';

  @override
  String get menuEditPublishing => 'Publishing…';

  @override
  String get menuEditRevert => 'Discard changes';

  @override
  String get menuEditPublished => 'Changes published';

  @override
  String get menuEditNoChanges => 'Nothing to publish';

  @override
  String get menuEditConflictTitle => 'This item changed elsewhere';

  @override
  String menuEditConflictBody(String fields) {
    return 'The server copy differs from the one you opened ($fields). Review the server copy first so you do not overwrite the web panel\'s changes.';
  }

  @override
  String get menuEditConflictReload => 'Load the server copy';

  @override
  String get menuEditConflictDiscard => 'Discard my changes';

  @override
  String get menuEditLeaveTitle => 'Discard unpublished changes?';

  @override
  String get menuEditLeaveBody =>
      'These changes have not reached the server yet and will be lost if you leave.';

  @override
  String get menuEditLeaveStay => 'Keep editing';

  @override
  String get menuEditLeaveDiscard => 'Discard and leave';

  @override
  String get menuEditErrorPrice => 'The price is not valid';

  @override
  String get menuEditErrorForm => 'The edit request was not accepted';

  @override
  String get menuItemCreateAction => 'New item';

  @override
  String get menuItemCreateTitle => 'Create menu item';

  @override
  String menuItemCreateTitleNamed(String name) {
    return 'New item in “$name”';
  }

  @override
  String get menuItemCreateLoading => 'Loading menu categories…';

  @override
  String get menuItemCreateLoadFailed =>
      'Could not load this menu to create an item';

  @override
  String get menuItemCreateNoCategories => 'This menu has no categories yet';

  @override
  String get menuItemCreateNoCategoriesBody =>
      'Every item belongs to a category; create one first.';

  @override
  String get menuItemCreateCategoryLabel => 'Category';

  @override
  String get menuItemCreateNameLabel => 'Item name';

  @override
  String get menuItemCreateNameHint => 'e.g. Pepperoni pizza';

  @override
  String get menuItemCreateCreated => 'Item created';

  @override
  String get menuItemCreateInvalidForm =>
      'The form is incomplete; check the marked fields';

  @override
  String get menuItemCreateUnpublishedBody =>
      'This item is not on the server yet; it is added to the menu only when you create it.';

  @override
  String menuItemCreateDiffName(String name) {
    return 'Name: $name';
  }

  @override
  String menuItemCreateDiffPrice(String price) {
    return 'Price: $price';
  }

  @override
  String menuItemCreateDiffDescription(String description) {
    return 'Description: $description';
  }

  @override
  String menuItemCreateDiffAvailable(String available) {
    return 'Status: $available';
  }

  @override
  String get menuItemCreatePublish => 'Create item';

  @override
  String get menuItemCreatePublishing => 'Creating…';

  @override
  String get menuItemCreateRevert => 'Clear the form';

  @override
  String get menuCategoryManageAction => 'Manage categories';

  @override
  String get menuCategoryTitle => 'Manage categories';

  @override
  String menuCategoryTitleNamed(String name) {
    return 'Categories of “$name”';
  }

  @override
  String get menuCategoryLoadFailed => 'Could not load this menu\'s categories';

  @override
  String get menuCategoryLoading => 'Loading categories…';

  @override
  String menuCategoryListTitle(String count) {
    return 'Menu categories ($count)';
  }

  @override
  String get menuCategoryEmpty => 'No categories yet';

  @override
  String get menuCategoryEmptyBody =>
      'Create the first category above so items can be added to it.';

  @override
  String get menuCategoryNewLabel => 'New category';

  @override
  String menuCategoryRenameTitle(String name) {
    return 'Rename “$name”';
  }

  @override
  String get menuCategoryNameLabel => 'Category name';

  @override
  String get menuCategoryNewHint => 'e.g. Drinks';

  @override
  String get menuCategoryUnpublishedBody =>
      'This change only lives on your phone; nothing is applied to the menu until you publish.';

  @override
  String get menuCategorySave => 'Save name';

  @override
  String get menuCategorySaving => 'Saving…';

  @override
  String get menuCategoryCreate => 'Create category';

  @override
  String get menuCategoryCreating => 'Creating…';

  @override
  String get menuCategoryRevert => 'Revert';

  @override
  String get menuCategoryCreated => 'Category created';

  @override
  String get menuCategoryRenamed => 'Category name saved';

  @override
  String get menuCategoryInvalidForm =>
      'The form is incomplete; check the category name';

  @override
  String menuCategoryDeleteTitle(String name) {
    return 'Delete “$name”?';
  }

  @override
  String get menuCategoryDeleteBody =>
      'Every item in this category is deleted too. This cannot be undone.';

  @override
  String get menuCategoryDeleteConfirm => 'Yes, delete';

  @override
  String get menuCategoryDeleted => 'Category deleted';

  @override
  String get menuCategoryRename => 'Rename';

  @override
  String get menuCategoryDelete => 'Delete category';
}
