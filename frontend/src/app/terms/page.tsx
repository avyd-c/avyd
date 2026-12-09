"use client";

import { Shield, FileText, CreditCard, Lock } from "lucide-react";
import MainHeader from "@/components/MainHeader";
import MainFooter from "@/components/MainFooter";

const sections = [
  {
    icon: <FileText className="w-6 h-6" />,
    title: "۱. استفاده از خدمات",
    content: `با استفاده از خدمات آوید، شما موافقت می‌کنید که این قوانین و مقررات را پذیرفته‌اید. شما مسئول حفظ محرمانگی اطلاعات حساب کاربری خود هستید و تایید می‌کنید که تمام اطلاعاتی که ارائه می‌دهید دقیق و به‌روز است. آوید حق تعلیق یا لغو حساب کاربری کاربرانی که این قوانین را نقض کنند، برای خود محفوظ می‌دارد.`,
  },
  {
    icon: <Shield className="w-6 h-6" />,
    title: "۲. حساب کاربری",
    content: `برای استفاده از برخی خدمات آوید، نیاز به ایجاد حساب کاربری دارید. شما مسئول تمام فعالیت‌هایی که تحت حساب کاربری شما انجام می‌شود، هستید. لطفاً بلافاصله آوید را از هرگونه استفاده غیرمجاز از حساب خود مطلع کنید. آوید هیچ‌گونه مسئولیتی در قبال خسارات ناشی از استفاده غیرمجاز از حساب شما ندارد.`,
  },
  {
    icon: <CreditCard className="w-6 h-6" />,
    title: "۳. پرداخت و اشتراک",
    content: `اشتراک‌های آوید به صورت ماهانه، ۶ ماهه یا سالانه فعال می‌شوند. پس از پایان دوره آزمایشی رایگان، برای ادامه استفاده از خدمات پولی، نیاز به پرداخت هزینه اشتراک دارید. هزینه‌ها غیرقابل بازگشت هستند مگر اینکه به طور صریح توسط آوید اعلام شود. آوید حق تغییر قیمت‌ها را برای خود محفوظ می‌دارد.`,
  },
  {
    icon: <Lock className="w-6 h-6" />,
    title: "۴. حریم خصوصی",
    content: `آوید به حریم خصوصی شما احترام می‌گذارد. اطلاعات شخصی شما مطابق با سیاست حفظ حریم خصوصی آوید جمع‌آوری، استفاده و نگهداری می‌شود. ما هرگز اطلاعات شخصی شما را به اشخاص ثالث بدون رضایت شما نمی‌فروشیم، مگر اینکه برای ارائه خدمات یا مطابق با قانون لازم باشد.`,
  },
];

export default function TermsPage() {
  return (
    <>
      <MainHeader />
      <main className="rtl bg-sand-50 dark:bg-night-900 text-right pt-32 pb-20">
        <div className="max-w-4xl mx-auto px-4 md:px-10">
          {/* Hero */}
          <section className="text-center mb-12">
            <span className="inline-flex items-center gap-2 rounded-full bg-red-100 dark:bg-red-500/15 text-red-700 dark:text-red-300 px-4 py-1.5 text-sm font-medium mb-4">
              <Shield className="w-4 h-4" />
              قوانین و مقررات
            </span>
            <h1 className="text-4xl md:text-5xl font-extrabold text-stone-900 dark:text-white leading-tight">
              قوانین و <span className="text-ember-700 dark:text-ember-500">مقررات</span>
            </h1>
            <p className="text-stone-600 dark:text-stone-300 text-lg mt-4">
              آخرین به‌روزرسانی: آبان ۱۴۰۵
            </p>
          </section>

          {/* Content */}
          <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6 md:p-8 space-y-8">
            {sections.map((section, i) => (
              <div key={i}>
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-10 h-10 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center shrink-0">
                    {section.icon}
                  </div>
                  <h2 className="text-xl font-bold text-stone-900 dark:text-white">
                    {section.title}
                  </h2>
                </div>
                <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed ps-13">
                  {section.content}
                </p>
              </div>
            ))}
          </div>
        </div>
      </main>
      <MainFooter />
    </>
  );
}
